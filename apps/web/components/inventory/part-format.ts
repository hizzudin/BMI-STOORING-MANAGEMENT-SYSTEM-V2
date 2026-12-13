import { PART_LATEST_ROWS, type PartStatus } from '@bmi/shared';
import type { Tone } from '../kit/StatusPill';

export const PART_TONES: Record<PartStatus, Tone> = {
  OK: 'success',
  Low: 'warning',
  'Out of stock': 'danger',
  Inactive: 'neutral',
};

/** "Latest 10 of 12" when a small table leaves rows out, else null. */
export const latestOf = (total: number): string | null =>
  total > PART_LATEST_ROWS ? `Latest ${PART_LATEST_ROWS} of ${total}` : null;
