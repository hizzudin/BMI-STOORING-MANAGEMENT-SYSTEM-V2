'use client';

import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { partsApi } from '../../lib/parts-api';
import { receiptsApi } from '../../lib/receipts-api';
import { PartDetail } from './PartDetail';
import { PartForm } from './PartForm';
import { PartList } from './PartList';
import { ReceiptDetail } from './ReceiptDetail';
import { ReceiptList } from './ReceiptList';

const useApi = () => useMemo(() => partsApi(), []);
const useReceipts = () => useMemo(() => receiptsApi(), []);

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

export function ReceiptListPage() {
  return <ReceiptList api={useReceipts()} />;
}

export function ReceiptDetailPage({ id }: { id: number }) {
  return <ReceiptDetail api={useReceipts()} id={id} replace={useRouter().replace} />;
}
