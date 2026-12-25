import type {
  CompletionRow,
  ConditionFieldDeclaration,
  ModuleRow,
  PermissionCode,
} from '@bmi/shared';
import type { Actor } from '../core/iam/actions.js';
import type { AuditGateway } from './accounts.js';
import type { IdempotencyGateway } from './idempotency.js';
import type { TxHandle } from './unit-of-work.js';

export type { TxHandle };

/** What a module's submit hooks receive (specs/design.md 5.26). */
export interface SubmitContext {
  spkId: number;
  stepId: number;
  sequenceNo: number;
  /** The frozen step options; the module parses them with its own schema (DEC-149). */
  stepConfig: unknown;
  actor: Actor;
  fileIds: readonly number[];
  now: Date;
}

/** DEC-155 [1]: what a module's verify hook receives: the submit context plus the decision. */
export interface VerifyContext extends SubmitContext {
  verifiedBy: number;
  /** BR-03: the submitter verified its own step in Setup mode. */
  selfVerified: boolean;
  note: string | null;
}

/**
 * What a module's document hooks receive (DEC-172 [B1], REQ-REG-006). M8: the reader is the actor
 * of the live document read; it is null while the completion freeze builds the snapshot as the
 * system, so a module must not depend on an actor being present.
 */
export interface DocumentContext {
  spkId: number;
  stepId: number;
  sequenceNo: number;
  /** The frozen step options; the module parses them with its own schema (DEC-149). */
  stepConfig: unknown;
  actor: Actor | null;
  now: Date;
}

/** A module's document rows, bound to one transaction: `documentRowsOf(code)(tx, ctx)`. */
export type DocumentRowsHook = (tx: TxHandle, ctx: DocumentContext) => Promise<CompletionRow[]>;

/** A module's refusal of a submit: 400 for the input, 409 for a state another action changed. */
export interface ModuleRefusal {
  status: 400 | 409;
  sentence: string;
}

/** A module's hooks bound to the gateways of one transaction. */
export interface BoundHooks {
  validate(ctx: SubmitContext): Promise<ModuleRefusal | null>;
  submit(ctx: SubmitContext): Promise<void>;
  /** DEC-155 [1]: a no-op when the module declares no onVerify. */
  verify(ctx: VerifyContext): Promise<void>;
}

export type BoundHooksFactory = (tx: TxHandle) => BoundHooks;

/**
 * DEC-149: the narrow port through which the engine and `core/spk` learn what a module code may do,
 * without importing any module.
 */
export interface ModuleCatalog {
  /** DEC-148: the execute capability the module's contract declares; null for a row with no code. */
  executeCapabilityOf(code: string): PermissionCode | null;
  /** The union over every registered module, sorted, each once. */
  executeCapabilities(): readonly PermissionCode[];
  hooksOf(code: string): BoundHooksFactory | null;
  /**
   * DEC-172 [B1]: the module's document rows hook, bound to a transaction; null when the module
   * declares none or is not in code. `core/spk` calls it per step in the SPK document.
   */
  documentRowsOf(code: string): DocumentRowsHook | null;
  isImplemented(code: string): boolean;
  /** TASK-318: the validated condition fields a module declares, or an empty list. */
  conditionFieldsOf?(code: string): readonly ConditionFieldDeclaration[];
}

/** A row as stored, with its id for the audit record and its optimistic lock (DEC-150). */
export type StoredModuleRow = ModuleRow & {
  id: number;
  version: number;
  /** TASK-319: the declaration persisted from the module contract (DEC-203). */
  conditionFields?: ConditionFieldDeclaration[];
};

/** DEC-150, DEC-151: the SPKs not Completed or Cancelled with a step of one module. */
export interface OpenSpks {
  count: number;
  /** The newest first, at most the limit asked for. */
  items: { id: number; spkNumber: string }[];
}

/** HTTP 409 (DEC-150): the unique name, checked by the service and by the unique index. */
export class ModuleNameTakenError extends Error {
  constructor() {
    super('Another module already has this name.');
    this.name = 'ModuleNameTakenError';
  }
}

/** The sentences of the two errors of new use, shared by the registry and the SPK services. */
export const MODULE_USE_MESSAGES = {
  notFound: 'This module was not found.',
  unavailable: 'This module is not available for new steps.',
} as const;

/** HTTP 404 in the registry, 400 for a step of an SPK (DEC-160). */
export class ModuleNotFoundError extends Error {
  constructor() {
    super(MODULE_USE_MESSAGES.notFound);
    this.name = 'ModuleNotFoundError';
  }
}

/** HTTP 409 (REQ-REG-005, DEC-151): inactive, or no module in code. */
export class ModuleUnavailableError extends Error {
  constructor() {
    super(MODULE_USE_MESSAGES.unavailable);
    this.name = 'ModuleUnavailableError';
  }
}

/**
 * TASK-207 (DEC-151, DEC-160): what a service that adds steps reads of assignment_modules, so
 * `core/spk` checks new use without the registry service.
 */
export interface ModuleUseGateway {
  /** The rows of these codes held FOR SHARE in id order, so a deactivation waits. */
  holdForUse(codes: readonly string[]): Promise<StoredModuleRow[]>;
  /** Every row, by sort_order, then id: the composer's palette. */
  rows(): Promise<StoredModuleRow[]>;
}

/**
 * §9.6 assignment_modules, read and changed by the registry service. DEC-151 lock rule: rows are
 * locked in id order, the writers with FOR NO KEY UPDATE (which never conflicts with the foreign
 * key of spk_assignments.module), the check for new use with FOR SHARE.
 */
export interface RegistryGateway extends ModuleUseGateway {
  /** Every row, by sort_order, then id. */
  list(): Promise<StoredModuleRow[]>;
  /** Per module code; a module with none is absent. With a code, only that module (merge review 1). */
  openSpks(limit: number, code?: string): Promise<Map<string, OpenSpks>>;
  /** The row held for update (FOR NO KEY UPDATE); null when absent. */
  lock(code: string): Promise<StoredModuleRow | null>;
  /** Every row held for update, in id order. */
  lockAll(): Promise<StoredModuleRow[]>;
  /** Another row has this name, regardless of case. */
  nameTaken(name: string, exceptId: number): Promise<boolean>;
  /** Each write checks the version (ConcurrentUpdateError), raises it and returns the row. */
  rename(id: number, name: string, version: number): Promise<StoredModuleRow>;
  setOrder(id: number, sortOrder: number, version: number): Promise<StoredModuleRow>;
  setActive(id: number, isActive: boolean, version: number): Promise<StoredModuleRow>;
}

export interface RegistryGateways {
  modules: RegistryGateway;
  audit: AuditGateway;
  idempotency: IdempotencyGateway;
}
