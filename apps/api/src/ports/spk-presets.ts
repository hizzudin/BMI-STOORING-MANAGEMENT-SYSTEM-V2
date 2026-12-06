import type { ComposerStep, SpkCategory } from '@bmi/shared';
import type { AuditGateway } from './accounts.js';
import type { IdempotencyGateway } from './idempotency.js';
import type { ModuleUseGateway } from './registry.js';

/**
 * TASK-208 (specs/design.md 5.32, REQ-REG-003, REQ-ENG-004, DEC-162, DEC-163): SPK presets. One
 * `spk_presets` row per version; a preset (its family) is the rows whose name is equal regardless
 * of case; its newest version is the row with the highest `version`, and its status is that row's.
 */

/** One version of a preset (§9.6 spk_presets). */
export interface PresetRow {
  id: number;
  name: string;
  category: SpkCategory;
  requiresDowntime: boolean;
  version: number;
  isActive: boolean;
  createdBy: number;
}

export type PresetStep = ComposerStep & { sequenceNo: number };

/** A preset at its newest version, with its steps and the masters that name it. */
export interface StoredPreset extends PresetRow {
  steps: PresetStep[];
  usedBy: { kind: 'Document type' | 'PM package'; id: number; name: string }[];
}

export const PRESET_MESSAGES = {
  notFound: 'This preset does not exist.',
  unknown: 'Choose the preset from the list.',
  notOffered: 'This preset is no longer offered.',
  nameTaken: 'Another preset already has this name.',
} as const;

/** HTTP 404: no preset whose newest version has this id. */
export class PresetNotFoundError extends Error {
  constructor() {
    super(PRESET_MESSAGES.notFound);
    this.name = 'PresetNotFoundError';
  }
}

/** HTTP 400: an SPK or a master names a preset that does not exist. */
export class PresetUnknownError extends Error {
  constructor() {
    super(PRESET_MESSAGES.unknown);
    this.name = 'PresetUnknownError';
  }
}

/** HTTP 409 (REQ-REG-005, DEC-149): a new use of a preset whose newest version is inactive. */
export class PresetNotOfferedError extends Error {
  constructor() {
    super(PRESET_MESSAGES.notOffered);
    this.name = 'PresetNotOfferedError';
  }
}

/** HTTP 409 (DEC-162 (3)): a rename to a name another preset has, regardless of case. */
export class PresetNameTakenError extends Error {
  constructor() {
    super(PRESET_MESSAGES.nameTaken);
    this.name = 'PresetNameTakenError';
  }
}

/**
 * DEC-163: what an SPK or a master reads of the presets. Global lock order: SPK row → preset
 * advisory lock → preset rows → module rows → master rows.
 */
export interface PresetUseGateway {
  /**
   * The row of this id FOR SHARE, then, in a second statement, its family's newest row FOR SHARE,
   * so a version a waiting save committed is seen; null when no such row.
   */
  holdForReference(id: number): Promise<{ row: PresetRow; newest: PresetRow } | null>;
  /** The newest row of the family of this id, without a lock; null when no such row. */
  newestOf(id: number): Promise<PresetRow | null>;
  /** The select of a master: the active presets at their newest version, and the newest of these ids' families. */
  choices(alsoIds: readonly number[]): Promise<PresetRow[]>;
}

export interface SpkPresetGateway extends PresetUseGateway {
  /** Every preset at its newest version with its steps and users, by name. */
  list(): Promise<StoredPreset[]>;
  /**
   * The advisory lock of the family (`lower(name)`), then its rows FOR UPDATE in id order; returns
   * them in version order, newest last (empty for a new name).
   */
  lockFamily(name: string): Promise<PresetRow[]>;
  /** The preset whose newest version has this id, without a lock; null otherwise. */
  findNewest(id: number): Promise<PresetRow | null>;
  /** The row and its steps 1 to n; returns the new id. */
  insertVersion(
    row: Omit<PresetRow, 'id' | 'isActive'>,
    steps: readonly ComposerStep[],
  ): Promise<number>;
  /** Every given version row, with `updated_at`. */
  rename(ids: readonly number[], name: string): Promise<void>;
  deactivate(ids: readonly number[]): Promise<void>;
  /** The masters that name one of `fromIds` now name `toId`; returns the moved document type ids. */
  moveReferences(fromIds: readonly number[], toId: number): Promise<number[]>;
  /** TASK-209, DEC-164 (3), DEC-165 S6: the same for `pm_packages`, with `updated_at`. */
  movePackageReferences(fromIds: readonly number[], toId: number): Promise<number[]>;
}

export interface SpkPresetGateways {
  presets: SpkPresetGateway;
  modules: ModuleUseGateway;
  audit: AuditGateway;
  idempotency: IdempotencyGateway;
}
