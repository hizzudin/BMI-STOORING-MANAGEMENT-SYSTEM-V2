import type { SpkDocument } from '@bmi/shared';
import type { TxHandle } from './unit-of-work.js';

/**
 * TASK-212 (DEC-171, DEC-172, §9.6 `spk_documents`): the frozen document row. The snapshot is the
 * Completed artifact; the three PDF columns are set together exactly once by the worker.
 */
export interface StoredDocument {
  spkId: number;
  snapshot: SpkDocument;
  templateVersion: number;
  /** The full SHA-256 of the canonical snapshot (the footer prints its first 8 uppercase hex). */
  checksum: string;
  frozenAt: Date;
  /** Set with the completed PDF, once; null until then. */
  pdf: { key: string; sha256: string; writtenAt: Date } | null;
}

export interface SpkDocumentGateway {
  /**
   * One row per SPK: the completion replay and a parallel decision keep the first row. The trigger
   * refuses every later change of the frozen columns.
   */
  insert(row: {
    spkId: number;
    snapshot: SpkDocument;
    templateVersion: number;
    checksum: string;
    frozenAt: Date;
  }): Promise<void>;
  read(spkId: number): Promise<StoredDocument | null>;
  /**
   * DEC-172: the completed PDF, set once. A second call with the same key/sha is a no-op (a retried
   * worker); anything else is refused by the trigger.
   */
  setPdf(spkId: number, pdf: { key: string; sha256: string; writtenAt: Date }): Promise<void>;
}

/** The transaction and the document rows, for a service that needs the module document hooks. */
export interface SpkDocumentGateways {
  /** DEC-172 [B1]: the module document hooks are bound to this transaction. */
  tx: TxHandle;
  documents: SpkDocumentGateway;
}
