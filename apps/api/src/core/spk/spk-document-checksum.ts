import {
  canonicalDocumentJson,
  type SpkDocument,
  type SpkDocumentV2,
  type SpkDocumentV3,
} from '@bmi/shared';
import { createHash } from 'node:crypto';

/**
 * TASK-212 (DEC-172 [B5], [B6]) and DEC-174 [B1]: the document checksum is computed on the server,
 * never in the web build. It covers the canonical frozen model of its own template version with the
 * `checksum` field omitted (no self-reference); a v1 snapshot keeps its stable v1 checksum. The full
 * SHA-256 is stored, the footer prints its first 8 uppercase hex.
 */
export function documentChecksum(
  model: SpkDocument | SpkDocumentV2 | SpkDocumentV3,
  version: number = model.templateVersion,
): string {
  return createHash('sha256').update(canonicalDocumentJson(model, version)).digest('hex');
}

/** The 8 uppercase hex the document footer prints. */
export function documentChecksumShort(checksum: string | null): string {
  return checksum === null ? '— (not final)' : checksum.slice(0, 8).toUpperCase();
}
