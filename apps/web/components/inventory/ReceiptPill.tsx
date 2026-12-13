import type { GoodsReceipt } from '@bmi/shared';
import { StatusPill } from '../kit/StatusPill';

/** SM-GR: Draft is neutral and Posted is done. */
export function ReceiptPill({ status }: { status: GoodsReceipt['status'] }) {
  return <StatusPill tone={status === 'Posted' ? 'success' : 'neutral'}>{status}</StatusPill>;
}
