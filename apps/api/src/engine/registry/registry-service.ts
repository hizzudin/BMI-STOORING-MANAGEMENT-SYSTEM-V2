import {
  unavailableModule,
  type AssignmentModule,
  type AssignmentModuleListResponse,
  type ModuleOrderRequest,
  type ModuleRenameRequest,
  type ModuleStatusChangeRequest,
} from '@bmi/shared';
import { allowedActions, assertAllowed, type Actor } from '../../core/iam/actions.js';
import { runIdempotent, type IdempotentResponse } from '../../core/idempotency/run-idempotent.js';
import { ConcurrentUpdateError } from '../../ports/errors.js';
import type { IdempotentRequest } from '../../ports/idempotency.js';
import {
  MODULE_USE_MESSAGES,
  ModuleNameTakenError,
  ModuleNotFoundError,
  ModuleUnavailableError,
  type ModuleCatalog,
  type OpenSpks,
  type RegistryGateways,
  type StoredModuleRow,
} from '../../ports/registry.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { MODULE_PAGE_POLICIES, MODULE_POLICIES } from './module-policies.js';

export const REGISTRY_MESSAGES = {
  ...MODULE_USE_MESSAGES,
  orderInvalid: 'The order must list every module once.',
} as const;

/** DEC-150, DEC-151: how many open SPK numbers a module row carries (the count is always full). */
export const OPEN_SPK_LIMIT = 50;

/** The audit record id of the palette order, which belongs to no one row (as the role matrix). */
const ORDER_RECORD_ID = 0;

/** Moved to the port (TASK-207) so `core/spk` throws the same errors; kept here for callers. */
export { ModuleNotFoundError, ModuleUnavailableError };

/** HTTP 400 (DEC-150): an order naming a module twice or one that does not exist. */
export class ModuleOrderInvalidError extends Error {
  constructor() {
    super(REGISTRY_MESSAGES.orderInvalid);
    this.name = 'ModuleOrderInvalidError';
  }
}

type Key = Omit<IdempotentRequest, 'userId'>;

/**
 * TASK-203 and TASK-215 (specs/design.md 5.26 and 5.27, REQ-REG-002, REQ-REG-005, REQ-REG-008,
 * DEC-148, DEC-150, DEC-151): the registry rows with whether each is offered, and their name,
 * palette order and status changed by a holder of `registry.manage`.
 */
export class RegistryService {
  constructor(
    private readonly unitOfWork: UnitOfWork<RegistryGateways>,
    private readonly catalog: ModuleCatalog,
  ) {}

  /** REQ-REG-002, REQ-REG-008: every row in palette order, with its use and what the actor may do. */
  async list(actor: Actor): Promise<AssignmentModuleListResponse> {
    const { rows, open } = await this.unitOfWork.run(async ({ modules }) => ({
      rows: await modules.list(),
      open: await modules.openSpks(OPEN_SPK_LIMIT),
    }));
    return {
      items: rows.map((row) => this.toItem(actor, row, open.get(row.code))),
      allowedActions: allowedActions(MODULE_PAGE_POLICIES, actor, null),
    };
  }

  /**
   * REQ-REG-005, DEC-149, DEC-151: the check of every way steps are added (Create SPK, presets,
   * change requests, system drafts), on the caller's own transaction. It holds every code of the
   * request at once (FOR SHARE, id order), so a deactivation cannot slip in between and two
   * requests never lock the same rows in opposite orders.
   */
  async assertOfferable(
    gateways: Pick<RegistryGateways, 'modules'>,
    codes: readonly string[],
  ): Promise<void> {
    const rows = await gateways.modules.holdForUse(codes);
    const problem = unavailableModule(rows, codes, (code) => this.catalog.isImplemented(code));
    if (problem === 'missing') throw new ModuleNotFoundError();
    if (problem === 'unavailable') throw new ModuleUnavailableError();
  }

  /** DEC-150: a new name, trimmed, unique regardless of case; no reason; one audit record. */
  rename(
    actor: Actor,
    code: string,
    request: ModuleRenameRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const row = await this.locked(gateways, code);
      assertAllowed(MODULE_POLICIES, actor, row, 'rename');
      if (row.version !== request.version) throw new ConcurrentUpdateError();
      const name = request.name.trim();
      if (name === row.name) {
        return {
          status: 200,
          body: this.toItem(actor, row, await this.openOf(gateways, row.code)),
        };
      }
      if (await gateways.modules.nameTaken(name, row.id)) throw new ModuleNameTakenError();
      const saved = await gateways.modules.rename(row.id, name, row.version);
      await gateways.audit.write({
        entity: 'assignment_module',
        entityId: row.id,
        action: 'rename',
        before: { name: row.name },
        after: { name },
        userId: actor.user.id,
        userRole: actor.user.role,
      });
      return {
        status: 200,
        body: this.toItem(actor, saved, await this.openOf(gateways, row.code)),
      };
    });
  }

  /**
   * DEC-150, DEC-151: the whole palette order, every module once; the modules are numbered 1 to n
   * and only the rows whose place changes are written (and raise their version).
   */
  reorder(actor: Actor, request: ModuleOrderRequest, key: Key): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      assertAllowed(MODULE_PAGE_POLICIES, actor, null, 'reorder');
      const rows = await gateways.modules.lockAll();
      const byCode = new Map(rows.map((row) => [row.code, row]));
      const codes = request.items.map((item) => item.code);
      if (new Set(codes).size !== codes.length || codes.some((code) => !byCode.has(code))) {
        throw new ModuleOrderInvalidError();
      }
      // A module added since the list was read, or one changed meanwhile: the list is stale.
      if (codes.length !== rows.length) throw new ConcurrentUpdateError();
      for (const item of request.items) {
        if (byCode.get(item.code)?.version !== item.version) throw new ConcurrentUpdateError();
      }
      const before = [...rows]
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
        .map((row) => row.code);
      let changed = false;
      for (const [index, code] of codes.entries()) {
        const row = byCode.get(code) as StoredModuleRow;
        if (row.sortOrder === index + 1) continue;
        byCode.set(code, await gateways.modules.setOrder(row.id, index + 1, row.version));
        changed = true;
      }
      if (changed) {
        await gateways.audit.write({
          entity: 'assignment_modules',
          entityId: ORDER_RECORD_ID,
          action: 'reorder',
          before: { order: before },
          after: { order: codes },
          userId: actor.user.id,
          userRole: actor.user.role,
        });
      }
      const open = await gateways.modules.openSpks(OPEN_SPK_LIMIT);
      const body: AssignmentModuleListResponse = {
        items: codes.map((code) =>
          this.toItem(actor, byCode.get(code) as StoredModuleRow, open.get(code)),
        ),
        allowedActions: allowedActions(MODULE_PAGE_POLICIES, actor, null),
      };
      return { status: 200, body };
    });
  }

  deactivate(
    actor: Actor,
    code: string,
    request: ModuleStatusChangeRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return this.setActive(actor, code, false, request, key);
  }

  activate(
    actor: Actor,
    code: string,
    request: ModuleStatusChangeRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return this.setActive(actor, code, true, request, key);
  }

  private setActive(
    actor: Actor,
    code: string,
    isActive: boolean,
    request: ModuleStatusChangeRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    const action = isActive ? 'activate' : 'deactivate';
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const row = await this.locked(gateways, code);
      // DEC-151: the policy on the locked row; a module already in that state is a 403.
      assertAllowed(MODULE_POLICIES, actor, row, action);
      const saved = await gateways.modules.setActive(row.id, isActive, row.version);
      await gateways.audit.write({
        entity: 'assignment_module',
        entityId: row.id,
        action,
        before: { isActive: row.isActive },
        after: { isActive },
        reason: request.reason,
        userId: actor.user.id,
        userRole: actor.user.role,
      });
      return {
        status: 200,
        body: this.toItem(actor, saved, await this.openOf(gateways, row.code)),
      };
    });
  }

  /** Merge review 1: a saved module answers with its open SPKs, as the list does. */
  private async openOf(gateways: RegistryGateways, code: string): Promise<OpenSpks | undefined> {
    return (await gateways.modules.openSpks(OPEN_SPK_LIMIT, code)).get(code);
  }

  private async locked(gateways: RegistryGateways, code: string): Promise<StoredModuleRow> {
    const row = await gateways.modules.lock(code);
    if (!row) throw new ModuleNotFoundError();
    return row;
  }

  private toItem(actor: Actor, row: StoredModuleRow, open?: OpenSpks): AssignmentModule {
    const implemented = this.catalog.isImplemented(row.code);
    return {
      code: row.code,
      name: row.name,
      uiComponent: row.uiComponent,
      configSchema: row.configSchema,
      creationSchema: row.creationSchema,
      executorRoles: row.executorRoles,
      costKind: row.costKind,
      tracksWorkTime: row.tracksWorkTime,
      isActive: row.isActive,
      sortOrder: row.sortOrder,
      icon: row.icon,
      implemented,
      offered: implemented && row.isActive,
      version: row.version,
      status: !implemented ? 'Not_in_code' : row.isActive ? 'Active' : 'Inactive',
      openSpkCount: open?.count ?? 0,
      openSpks: open?.items ?? [],
      allowedActions: allowedActions(MODULE_POLICIES, actor, row),
    };
  }
}
