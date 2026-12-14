import { PART_LATEST_ROWS, quantityText, type PartListItem, type PartStatus } from '@bmi/shared';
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

/** In or Out of a stock card: empty when nothing moved that way. */
export const movedText = (quantity: string, unit: PartListItem['unit']): string =>
  Number(quantity) === 0 ? '' : quantityText(quantity, unit);

/** A part in a select: name and SKU, an inactive one marked. */
export const partOption = ({ name, sku, isActive }: PartListItem): string =>
  `${name} · ${sku}${isActive ? '' : ' (inactive)'}`;

export const stockCardPath = (partId: number): string => `/inventory/stock-card?part=${partId}`;
