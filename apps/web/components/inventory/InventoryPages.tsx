'use client';

import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { partsApi } from '../../lib/parts-api';
import { receiptsApi } from '../../lib/receipts-api';
import { vendorsApi } from '../../lib/vendors-api';
import { PartDetail } from './PartDetail';
import { PartForm } from './PartForm';
import { PartList } from './PartList';
import { ReceiptCorrection } from './ReceiptCorrection';
import { ReceiptDetail } from './ReceiptDetail';
import { ReceiptForm } from './ReceiptForm';
import { ReceiptList } from './ReceiptList';
import { StockCardPage } from './StockCardPage';

const useApi = () => useMemo(() => partsApi(), []);
const useReceipts = () => useMemo(() => receiptsApi(), []);
const useVendors = () => useMemo(() => vendorsApi(), []);

/** Inventory wired to the API of the browser. */
export function PartListPage() {
  return <PartList api={useApi()} />;
}

export function PartDetailPage({ id }: { id: number }) {
  return <PartDetail api={useApi()} id={id} />;
}

export function AddPartPage() {
  const router = useRouter();
  return <PartForm api={useApi()} mode={{ kind: 'add' }} navigate={(path) => router.push(path)} />;
}

export function EditPartPage({ id }: { id: number }) {
  const router = useRouter();
  return (
    <PartForm api={useApi()} mode={{ kind: 'edit', id }} navigate={(path) => router.push(path)} />
  );
}

/** Another part replaces the address, so Back leaves the stock card. */
export function StockCardRoutePage({ partId }: { partId: number | null }) {
  const router = useRouter();
  return (
    <StockCardPage
      api={useApi()}
      partId={partId}
      navigate={(path) => router.replace(path, { scroll: false })}
    />
  );
}

export function ReceiptListPage() {
  return <ReceiptList api={useReceipts()} />;
}

export function ReceiptDetailPage({ id }: { id: number }) {
  return <ReceiptDetail api={useReceipts()} id={id} replace={useRouter().replace} />;
}

/** New Goods Receipt without an id, else the form of a draft. */
export function ReceiptFormPage({ id }: { id: number | null }) {
  const router = useRouter();
  return (
    <ReceiptForm
      api={useReceipts()}
      parts={useApi()}
      vendors={useVendors()}
      id={id}
      navigate={(path) => router.push(path)}
      setAddress={(path) => window.history.replaceState(null, '', path)}
    />
  );
}

export function ReceiptCorrectionPage({ id }: { id: number }) {
  const router = useRouter();
  return <ReceiptCorrection api={useReceipts()} id={id} navigate={(path) => router.push(path)} />;
}
