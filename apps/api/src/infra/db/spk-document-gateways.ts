import {
  parseStoredDocument,
  type SpkDocument,
  type SpkDocumentV2,
  type SpkDocumentV3,
} from '@bmi/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type {
  SpkDocumentGateway,
  SpkDocumentGateways,
  StoredDocument,
} from '../../ports/spk-documents.js';
import { spkDocuments } from './schema/index.js';
import type { DbTransaction } from './unit-of-work.js';

/**
 * TASK-212 (DEC-171, DEC-172): §9.6 `spk_documents`. The insert is idempotent per SPK (the
 * completion replay keeps one row); the trigger in migration 0021 enforces the append-only rule.
 */
export class DrizzleSpkDocumentGateway implements SpkDocumentGateway {
  constructor(private readonly tx: DbTransaction) {}

  async insert(row: {
    spkId: number;
    snapshot: SpkDocument | SpkDocumentV2 | SpkDocumentV3;
    templateVersion: number;
    checksum: string;
    frozenAt: Date;
  }): Promise<void> {
    await this.tx
      .insert(spkDocuments)
      .values({
        spkId: row.spkId,
        snapshot: row.snapshot,
        templateVersion: row.templateVersion,
        checksum: row.checksum,
        frozenAt: row.frozenAt,
      })
      .onConflictDoNothing({ target: spkDocuments.spkId });
  }

  async read(spkId: number): Promise<StoredDocument | null> {
    const [row] = await this.tx
      .select()
      .from(spkDocuments)
      .where(eq(spkDocuments.spkId, spkId))
      .limit(1);
    if (!row) return null;
    const rawSnapshot = typeof row.snapshot === 'string' ? JSON.parse(row.snapshot) : row.snapshot;
    return {
      spkId: row.spkId,
      snapshot: parseStoredDocument(rawSnapshot, row.templateVersion),
      templateVersion: row.templateVersion,
      checksum: row.checksum.trim(),
      frozenAt: row.frozenAt,
      pdf:
        row.pdfKey !== null && row.pdfSha256 !== null && row.pdfWrittenAt !== null
          ? {
              key: row.pdfKey,
              sha256: row.pdfSha256.trim(),
              writtenAt: row.pdfWrittenAt,
            }
          : null,
    };
  }

  async setPdf(
    spkId: number,
    pdf: { key: string; sha256: string; writtenAt: Date },
  ): Promise<void> {
    await this.tx
      .update(spkDocuments)
      .set({
        pdfKey: pdf.key,
        pdfSha256: pdf.sha256,
        pdfWrittenAt: pdf.writtenAt,
        updatedAt: sql`now()`,
      })
      .where(and(eq(spkDocuments.spkId, spkId), isNull(spkDocuments.pdfKey)));
  }
}

export const spkDocumentGateways = (tx: DbTransaction): SpkDocumentGateways => ({
  tx: tx as unknown as SpkDocumentGateways['tx'],
  documents: new DrizzleSpkDocumentGateway(tx),
});
