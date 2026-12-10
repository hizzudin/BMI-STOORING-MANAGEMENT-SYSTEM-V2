import { canonicalDocumentJson, type SpkDocument } from '@bmi/shared';
import { createHash } from 'node:crypto';

/**
 * TASK-212 (DEC-172 [B5], [B6]): the document checksum is computed on the server, never in the web
 * build. It covers the canonical frozen model with its own `checksum` field omitted (no
 * self-reference); the full SHA-256 is stored, the footer prints its first 8 uppercase hex.
 */
export function documentChecksum(model: SpkDocument): string {
  return createHash('sha256').update(canonicalDocumentJson(model)).digest('hex');
}

/** The 8 uppercase hex the document footer prints. */
export function documentChecksumShort(checksum: string | null): string {
  return checksum === null ? '— (not final)' : checksum.slice(0, 8).toUpperCase();
}
