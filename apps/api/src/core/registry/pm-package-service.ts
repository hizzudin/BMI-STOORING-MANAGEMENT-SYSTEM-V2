import {
  pmIntervalProblem,
  type PmPackage,
  type PmPackageListResponse,
  type PmPackageRequest,
  type PmPackageStatusRequest,
  type PmPackageUpdateRequest,
} from '@bmi/shared';
import { ConcurrentUpdateError } from '../../ports/errors.js';
import type { IdempotentRequest } from '../../ports/idempotency.js';
import {
  PM_PACKAGE_MESSAGES,
  PmPackageCodeTakenError,
  PmPackageInvalidError,
  PmPackageNotFoundError,
  type PmPackageGateways,
  type PmPackageRow,
} from '../../ports/pm-packages.js';
import {
  PresetNotOfferedError,
  PresetUnknownError,
  type PresetRow,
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
import { PM_PACKAGE_PAGE_POLICIES, PM_PACKAGE_POLICIES } from './pm-package-policies.js';

type Key = Omit<IdempotentRequest, 'userId'>;
type HeldPreset = { row: PresetRow; newest: PresetRow };

/**
 * TASK-209 (specs/design.md 5.33, REQ-REG-007, DEC-70, DEC-164, DEC-165): PM packages per vehicle
 * class. A package belongs to one class; the class decides the intervals; the SPK preset is
 * optional. The preset rows are held FOR SHARE before the package row (global lock order, 5.32).
 */
export class PmPackageService {
  constructor(private readonly unitOfWork: UnitOfWork<PmPackageGateways>) {}

  /** registry.manage: the page, its class list and the preset select. */
  list(actor: Actor): Promise<PmPackageListResponse> {
    if (!actor.capabilities.has('registry.manage')) {
      throw new ActionRefusedError('pm_packages', NOT_ALLOWED);
    }
    return this.unitOfWork.run(async ({ pmPackages, vehicleClasses, presets }) => {
      const rows = await pmPackages.list();
      const named = rows.flatMap((row) => (row.presetId === null ? [] : [row.presetId]));
      const choices = await presets.choices(named);
      const byId = new Map(choices.map((preset) => [preset.id, preset]));
      return {
        packages: rows.map((row) => this.view(actor, row, this.presetOf(byId, row))),
        classes: await vehicleClasses.list(),
        presets: choices.map((preset) => this.presetView(preset)),
        allowedActions: allowedActions(PM_PACKAGE_PAGE_POLICIES, actor, null),
      };
    });
  }

  /** C-31: New package. A class that is inactive takes no new package; the preset is optional. */
  create(actor: Actor, request: PmPackageRequest, key: Key): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      assertAllowed(PM_PACKAGE_PAGE_POLICIES, actor, null, 'create');
      const classRow = await gateways.vehicleClasses.findById(request.vehicleClassId);
      if (!classRow) throw new PmPackageInvalidError(PM_PACKAGE_MESSAGES.unknownClass);
      if (!classRow.isActive) throw new PmPackageInvalidError(PM_PACKAGE_MESSAGES.inactiveClass);
      const problem = pmIntervalProblem(
        classRow.unitKind,
        request.intervalKm,
        request.intervalDays,
      );
      if (problem) throw new PmPackageInvalidError(problem);
      const held = request.presetId === null ? null : await this.hold(gateways, request.presetId);
      const presetId = held === null ? null : this.activeNewest(held);
      if (await gateways.pmPackages.codeTaken(classRow.id, request.code)) {
        throw new PmPackageCodeTakenError();
      }
      const id = await gateways.pmPackages.insert(
        classRow.id,
        {
          code: request.code,
          name: request.name,
          intervalKm: request.intervalKm,
          intervalDays: request.intervalDays,
          presetId,
          isActive: true,
        },
        request.tasks,
      );
      const after = await this.stored(gateways, id);
      await this.audit(gateways, actor, id, 'create', null, after);
      return {
        status: 201,
        body: { pmPackage: await this.viewOf(gateways, actor, after) },
      };
    });
  }

  /**
   * C-17: Save package. DEC-165 B1: the picked preset is held first (always, even in the stored
   * family), then the package row is locked and read; absent presetId keeps the locked value and
   * null clears it. The class cannot change (DEC-164 (2)).
   */
  update(
    actor: Actor,
    id: number,
    request: PmPackageUpdateRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const held =
        request.presetId === undefined || request.presetId === null
          ? null
          : await this.hold(gateways, request.presetId);
      const before = await this.locked(gateways, id);
      assertAllowed(PM_PACKAGE_POLICIES, actor, before, 'edit');
      if (before.version !== request.version) throw new ConcurrentUpdateError();
      // DEC-165: the preset is resolved before the interval and code checks, as the note orders them.
      const presetId = await this.resolvePreset(gateways, held, before.presetId, request.presetId);
      const problem = pmIntervalProblem(before.unitKind, request.intervalKm, request.intervalDays);
      if (problem) throw new PmPackageInvalidError(problem);
      if (await gateways.pmPackages.codeTaken(before.vehicleClassId, request.code, id)) {
        throw new PmPackageCodeTakenError();
      }
      await gateways.pmPackages.update(
        id,
        {
          code: request.code,
          name: request.name,
          intervalKm: request.intervalKm,
          intervalDays: request.intervalDays,
          presetId,
          isActive: before.isActive,
        },
        before.version,
        request.tasks,
      );
      const after = await this.stored(gateways, id);
      await this.audit(gateways, actor, id, 'update', before, after);
      return { status: 200, body: { pmPackage: await this.viewOf(gateways, actor, after) } };
    });
  }

  /** C-32 / DEC-164 (5): no delete; Deactivate keeps the row and Activate returns it. */
  deactivate(
    actor: Actor,
    id: number,
    request: PmPackageStatusRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return this.setActive(actor, id, request, key, false);
  }

  activate(
    actor: Actor,
    id: number,
    request: PmPackageStatusRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return this.setActive(actor, id, request, key, true);
  }

  private setActive(
    actor: Actor,
    id: number,
    request: PmPackageStatusRequest,
    key: Key,
    active: boolean,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const before = await this.locked(gateways, id);
      // DEC-165 N4: the state policy first (403 when it is already in that state), then the version.
      assertAllowed(PM_PACKAGE_POLICIES, actor, before, active ? 'activate' : 'deactivate');
      if (before.version !== request.version) throw new ConcurrentUpdateError();
      await gateways.pmPackages.setActive(id, active, before.version);
      const after = await this.stored(gateways, id);
      await this.audit(gateways, actor, id, active ? 'activate' : 'deactivate', before, after);
      return { status: 200, body: { pmPackage: await this.viewOf(gateways, actor, after) } };
    });
  }

  /** The picked preset held FOR SHARE; 400 when it does not exist. */
  private async hold(gateways: PmPackageGateways, presetId: number): Promise<HeldPreset> {
    const held = await gateways.presets.holdForReference(presetId);
    if (!held) throw new PresetUnknownError();
    return held;
  }

  /** A new use (create): an inactive family is 409, otherwise its newest version is stored. */
  private activeNewest(held: HeldPreset): number {
    if (!held.newest.isActive) throw new PresetNotOfferedError();
    return held.newest.id;
  }

  /**
   * DEC-165 S2/B4: absent keeps the locked value; null clears; a pick in the stored family keeps
   * the stored id with no active check; any other must be an active family and stores its newest.
   */
  private async resolvePreset(
    gateways: PmPackageGateways,
    held: HeldPreset | null,
    stored: number | null,
    requested: number | null | undefined,
  ): Promise<number | null> {
    if (requested === undefined) return stored;
    if (requested === null) return null;
    if (held === null) throw new PresetUnknownError();
    if (stored !== null && (await gateways.presets.newestOf(stored))?.id === held.newest.id) {
      return stored;
    }
    return this.activeNewest(held);
  }

  /** The row locked FOR UPDATE with its tasks (DEC-165 S5); 404 when no package has this id. */
  private async locked(gateways: PmPackageGateways, id: number): Promise<PmPackageRow> {
    const row = await gateways.pmPackages.findById(id, { forUpdate: true });
    if (!row) throw new PmPackageNotFoundError();
    return row;
  }

  private async stored(gateways: PmPackageGateways, id: number): Promise<PmPackageRow> {
    const row = await gateways.pmPackages.findById(id);
    if (!row) throw new PmPackageNotFoundError();
    return row;
  }

  private async viewOf(
    gateways: PmPackageGateways,
    actor: Actor,
    row: PmPackageRow,
  ): Promise<PmPackage> {
    const preset = row.presetId === null ? null : await gateways.presets.newestOf(row.presetId);
    return this.view(actor, row, preset);
  }

  private presetOf(byId: ReadonlyMap<number, PresetRow>, row: PmPackageRow): PresetRow | null {
    return row.presetId === null ? null : (byId.get(row.presetId) ?? null);
  }

  private view(actor: Actor, row: PmPackageRow, preset: PresetRow | null): PmPackage {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      vehicleClassId: row.vehicleClassId,
      vehicleClassName: row.vehicleClassName,
      unitKind: row.unitKind,
      intervalKm: row.intervalKm,
      intervalDays: row.intervalDays,
      presetId: row.presetId,
      preset: preset === null ? null : this.presetView(preset),
      isActive: row.isActive,
      status: row.isActive ? 'Active' : 'Inactive',
      tasks: row.tasks.map((task) => ({ id: task.id, description: task.description })),
      version: row.version,
      allowedActions: allowedActions(PM_PACKAGE_POLICIES, actor, row),
    };
  }

  private presetView(preset: PresetRow): NonNullable<PmPackage['preset']> {
    return {
      id: preset.id,
      name: preset.name,
      version: preset.version,
      active: preset.isActive,
    };
  }

  /** One audit record per save, with the fields and the tasks before and after (DEC-164 (5)). */
  private audit(
    gateways: PmPackageGateways,
    actor: Actor,
    id: number,
    action: string,
    before: PmPackageRow | null,
    after: PmPackageRow,
  ): Promise<number> {
    return gateways.audit.write({
      entity: 'pm_package',
      entityId: id,
      action,
      ...(before === null ? {} : { before: this.recordOf(before) }),
      after: this.recordOf(after),
      userId: actor.user.id,
      userRole: actor.user.role,
    });
  }

  private recordOf(row: PmPackageRow) {
    return {
      code: row.code,
      name: row.name,
      vehicleClassId: row.vehicleClassId,
      intervalKm: row.intervalKm,
      intervalDays: row.intervalDays,
      presetId: row.presetId,
      isActive: row.isActive,
      version: row.version,
      tasks: row.tasks.map((task) => task.description),
    };
  }
}
