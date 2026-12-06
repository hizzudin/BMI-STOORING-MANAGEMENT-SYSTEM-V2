import type { UnitKind } from '@bmi/shared';
import type { AuditGateway } from './accounts.js';
import type { IdempotencyGateway } from './idempotency.js';
import type { PresetUseGateway } from './spk-presets.js';

/**
 * TASK-209 (specs/design.md 5.33, REQ-REG-007, DEC-70, DEC-164, DEC-165): PM packages per vehicle
 * class. A package belongs to one class; a Towed class takes days only; the SPK preset is optional.
 */

/** One task of a package, in its order (§9.5 pm_tasks). */
export interface PmPackageTask {
  id: number;
  description: string;
}

/** §9.5 pm_packages with its class and its ordered tasks. */
export interface PmPackageRow {
  id: number;
  code: string;
  name: string;
  vehicleClassId: number;
  vehicleClassName: string;
  unitKind: UnitKind;
  intervalKm: number | null;
  intervalDays: number;
  presetId: number | null;
  isActive: boolean;
  version: number;
  tasks: PmPackageTask[];
}

/** What a save writes; the class is set on create only (DEC-164 (2)). */
export type PmPackageFields = Pick<
  PmPackageRow,
  'code' | 'name' | 'intervalKm' | 'intervalDays' | 'presetId' | 'isActive'
>;

/** The class select and filter: a narrow read, not the whole class master. */
export interface VehicleClassLookup {
  list(): Promise<
    { id: number; code: string; name: string; unitKind: UnitKind; isActive: boolean }[]
  >;
  findById(
    id: number,
  ): Promise<{ id: number; name: string; unitKind: UnitKind; isActive: boolean } | null>;
}

/**
 * DEC-165 B1/S5: `findById` includes inactive packages (Edit package and Activate act on them);
 * `forUpdate` locks only the `pm_packages` row and the tasks are read after it. A `23505` on
 * `uq_pm_packages_code` is `PmPackageCodeTakenError`, never a raw database error (DEC-165 B2).
 */
export interface PmPackageGateway {
  list(): Promise<PmPackageRow[]>;
  findById(id: number, options?: { forUpdate?: boolean }): Promise<PmPackageRow | null>;
  codeTaken(vehicleClassId: number, code: string, exceptId?: number): Promise<boolean>;
  insert(
    vehicleClassId: number,
    fields: PmPackageFields,
    tasks: readonly string[],
  ): Promise<number>;
  update(
    id: number,
    fields: PmPackageFields,
    version: number,
    tasks: readonly string[],
  ): Promise<void>;
  setActive(id: number, isActive: boolean, version: number): Promise<void>;
}

export interface PmPackageGateways {
  pmPackages: PmPackageGateway;
  vehicleClasses: VehicleClassLookup;
  /** DEC-163/§5.32: held before the package row (global lock order). */
  presets: PresetUseGateway;
  audit: AuditGateway;
  idempotency: IdempotencyGateway;
}

export const PM_PACKAGE_MESSAGES = {
  notFound: 'This PM package does not exist.',
  codeTaken: 'Another package of this class already has this code.',
  unknownClass: 'Choose the vehicle class from the list.',
  inactiveClass: 'This vehicle class is not active.',
} as const;

/** HTTP 404: no package with this id. */
export class PmPackageNotFoundError extends Error {
  constructor() {
    super(PM_PACKAGE_MESSAGES.notFound);
    this.name = 'PmPackageNotFoundError';
  }
}

/** HTTP 409: another package of the class already has this code regardless of case (DEC-165 B2). */
export class PmPackageCodeTakenError extends Error {
  constructor() {
    super(PM_PACKAGE_MESSAGES.codeTaken);
    this.name = 'PmPackageCodeTakenError';
  }
}

/** HTTP 400: the class, the interval or the task list does not fit the class. */
export class PmPackageInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PmPackageInvalidError';
  }
}
