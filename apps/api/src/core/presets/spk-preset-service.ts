import type {
  SpkPreset,
  SpkPresetListResponse,
  SpkPresetRenameRequest,
  SpkPresetRequest,
} from '@bmi/shared';
import { ConcurrentUpdateError } from '../../ports/errors.js';
import type { IdempotentRequest } from '../../ports/idempotency.js';
import type { ModuleCatalog } from '../../ports/registry.js';
import {
  PresetNameTakenError,
  PresetNotFoundError,
  type PresetRow,
  type SpkPresetGateways,
  type StoredPreset,
} from '../../ports/spk-presets.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { runIdempotent, type IdempotentResponse } from '../idempotency/run-idempotent.js';
import {
  ActionRefusedError,
  allowedActions,
  assertAllowed,
  NOT_ALLOWED,
  type Actor,
} from '../iam/actions.js';
import { composeSteps } from '../spk/compose-steps.js';
import { SPK_PRESET_PAGE_POLICIES, SPK_PRESET_POLICIES } from './preset-policies.js';

type Key = Omit<IdempotentRequest, 'userId'>;

/** Lowercase in JavaScript code-unit order (never localeCompare), so every process locks alike. */
const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * TASK-208 (specs/design.md 5.32, REQ-REG-003, REQ-REG-005, REQ-ENG-004, DEC-162, DEC-163): SPK
 * presets. A preset is one name with versions; Save as preset adds a version and moves the masters
 * to it; Rename and Deactivate act on every version. Each writer takes the family's advisory lock
 * first and re-checks the newest version under it (DEC-163 B1).
 */
export class SpkPresetService {
  constructor(
    private readonly unitOfWork: UnitOfWork<SpkPresetGateways>,
    private readonly catalog: Pick<ModuleCatalog, 'isImplemented'>,
  ) {}

  /** Every preset at its newest version; Start from preset reads it too, so spk.create may. */
  async list(actor: Actor): Promise<SpkPresetListResponse> {
    if (!actor.capabilities.has('registry.manage') && !actor.capabilities.has('spk.create')) {
      throw new ActionRefusedError('view', NOT_ALLOWED);
    }
    return this.unitOfWork.run(async ({ presets }) => ({
      presets: (await presets.list()).map((preset) => this.view(actor, preset)),
      allowedActions: allowedActions(SPK_PRESET_PAGE_POLICIES, actor, null),
    }));
  }

  /**
   * Save as preset (DEC-162 (6)): the steps are checked as an SPK's, each one a new use; a new name
   * is version 1, a name matched regardless of case is its newest + 1 with the stored name, active
   * again; the masters that named an older version now name the new one.
   */
  save(actor: Actor, request: SpkPresetRequest, key: Key): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      assertAllowed(SPK_PRESET_PAGE_POLICIES, actor, null, 'create');
      const family = await gateways.presets.lockFamily(request.name);
      const { steps } = await composeSteps(gateways.modules, this.catalog, request.steps, []);
      const newest = family.at(-1);
      const id = await gateways.presets.insertVersion(
        {
          name: newest?.name ?? request.name,
          category: request.category,
          requiresDowntime: request.requiresDowntime,
          version: (newest?.version ?? 0) + 1,
          createdBy: actor.user.id,
        },
        steps,
      );
      const olderIds = family.map((row) => row.id);
      const moved = await gateways.presets.moveReferences(olderIds, id);
      const movedPackages = await gateways.presets.movePackageReferences(olderIds, id);
      const saved = await this.stored(gateways, id);
      const { usedBy: _usedBy, ...record } = saved;
      await gateways.audit.write({
        entity: 'spk_preset',
        entityId: id,
        action: newest ? 'new_version' : 'create',
        ...(newest ? { before: { id: newest.id, version: newest.version } } : {}),
        after: { ...record, movedDocumentTypes: moved, movedPmPackages: movedPackages },
        userId: actor.user.id,
        userRole: actor.user.role,
      });
      return { status: 201, body: { preset: this.view(actor, saved) } };
    });
  }

  /** DEC-162 (3), DEC-163: every version renamed; unique regardless of case; `currentName` is checked. */
  rename(
    actor: Actor,
    id: number,
    request: SpkPresetRenameRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const found = await gateways.presets.findNewest(id);
      if (!found) throw new PresetNotFoundError();
      const oldKey = found.name.toLowerCase();
      const newKey = request.name.toLowerCase();
      let rows: PresetRow[] = [];
      let taken = false;
      for (const name of [...new Set([oldKey, newKey])].sort(byCodeUnit)) {
        const locked = await gateways.presets.lockFamily(name);
        if (name === oldKey) rows = locked;
        else taken = locked.length > 0;
      }
      const newest = this.current(rows, id);
      if (newest.name !== request.currentName) throw new ConcurrentUpdateError();
      assertAllowed(SPK_PRESET_POLICIES, actor, newest, 'rename');
      if (request.name !== newest.name) {
        if (taken) throw new PresetNameTakenError();
        await gateways.presets.rename(
          rows.map((row) => row.id),
          request.name,
        );
        await gateways.audit.write({
          entity: 'spk_preset',
          entityId: id,
          action: 'rename',
          before: { name: newest.name },
          after: { name: request.name },
          userId: actor.user.id,
          userRole: actor.user.role,
        });
      }
      return { status: 200, body: { preset: this.view(actor, await this.stored(gateways, id)) } };
    });
  }

  /** DEC-162 (3): every version inactive; masters and SPKs keep their reference; no Activate. */
  deactivate(actor: Actor, id: number, key: Key): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const found = await gateways.presets.findNewest(id);
      if (!found) throw new PresetNotFoundError();
      const rows = await gateways.presets.lockFamily(found.name);
      const newest = this.current(rows, id);
      assertAllowed(SPK_PRESET_POLICIES, actor, newest, 'deactivate');
      const ids = rows.map((row) => row.id);
      await gateways.presets.deactivate(ids);
      await gateways.audit.write({
        entity: 'spk_preset',
        entityId: id,
        action: 'deactivate',
        after: { ids },
        userId: actor.user.id,
        userRole: actor.user.role,
      });
      return { status: 200, body: { preset: this.view(actor, await this.stored(gateways, id)) } };
    });
  }

  /** DEC-163 B1: under the lock, the family's newest row must still be the one on screen. */
  private current(rows: readonly PresetRow[], id: number): PresetRow {
    const newest = rows.at(-1);
    if (newest?.id !== id) throw new ConcurrentUpdateError();
    return newest;
  }

  private async stored(gateways: SpkPresetGateways, id: number): Promise<StoredPreset> {
    const found = (await gateways.presets.list()).find((preset) => preset.id === id);
    if (!found) throw new PresetNotFoundError();
    return found;
  }

  private view(actor: Actor, preset: StoredPreset): SpkPreset {
    return {
      id: preset.id,
      name: preset.name,
      category: preset.category,
      requiresDowntime: preset.requiresDowntime,
      version: preset.version,
      status: preset.isActive ? 'Active' : 'Inactive',
      steps: preset.steps.map((step) => ({ ...step })),
      usedBy: preset.usedBy.map((user) => ({ ...user })),
      allowedActions: allowedActions(SPK_PRESET_POLICIES, actor, preset),
    };
  }
}
