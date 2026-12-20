import type { ConditionField, ConditionFieldRegistry, FieldValue } from '@bmi/shared';
import type { TxHandle } from './unit-of-work.js';

// TASK-318 (DEC-183, DEC-196): read-only condition catalogue and snapshot providers.

export type ConditionValue = { present: true; value: FieldValue } | { present: false };

export interface ConditionDataProvider {
  /** Reads only the named keys once, inside the caller's transaction; never writes. */
  read(
    spkId: number,
    keys: readonly string[],
    tx: TxHandle,
  ): Promise<Record<string, ConditionValue>>;
}

export interface ConditionCatalog {
  registry: ConditionFieldRegistry;
  provider: ConditionDataProvider;
}

export type { ConditionField, ConditionFieldRegistry, FieldValue };
