import { SpkDocumentSchema, type SpkDocument } from '@bmi/shared';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { documentChecksum } from '../../../src/core/spk/spk-document-checksum.js';
import { testPool } from '../harness/database.js';

/** The approved typed fixtures of the golden test (ADR-0001: dummy data, never artboard values). */
const FIXTURE_DIR = join(import.meta.dirname, '../../fixtures/spk-document');

export type FixtureName = 'normal' | 'maximal';

export async function documentFixture(name: FixtureName): Promise<SpkDocument> {
  const json = await readFile(join(FIXTURE_DIR, `${name}.json`), 'utf8');
  return SpkDocumentSchema.parse(JSON.parse(json));
}

/** The storage env the app's service uses; the keys below must name the same folder. */
const keyEnv = (): string => process.env.STORAGE_ENV ?? 'local';

export const finalKey = (spkId: number, templateVersion = 1): string =>
  `${keyEnv()}/spk-documents/spk-${spkId}-final-t${templateVersion}.pdf`;

export const liveKey = (spkId: number, spkVersion: number, templateVersion = 1): string =>
  `${keyEnv()}/spk-documents/spk-${spkId}-v${spkVersion}-t${templateVersion}.pdf`;

/** The frozen `spk_documents` row of a Completed SPK; returns its full checksum. */
export async function insertStoredDocument(
  spkId: number,
  snapshot: SpkDocument,
  frozenAt: Date,
  templateVersion = 1,
): Promise<string> {
  const checksum = documentChecksum(snapshot);
  const frozen: SpkDocument = { ...snapshot, checksum };
  await testPool().query(
    `INSERT INTO spk_documents (spk_id, snapshot, template_version, checksum, frozen_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [spkId, JSON.stringify(frozen), templateVersion, checksum, frozenAt],
  );
  return checksum;
}

/** The SPK row version the PDF request sends back (NFR-03). */
export async function spkVersion(spkId: number): Promise<number> {
  const { rows } = await testPool().query<{ version: number }>(
    'SELECT version FROM spks WHERE id = $1',
    [spkId],
  );
  return rows[0]?.version ?? 0;
}
