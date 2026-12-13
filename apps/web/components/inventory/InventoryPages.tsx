'use client';

import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { partsApi } from '../../lib/parts-api';
import { PartDetail } from './PartDetail';
import { PartForm } from './PartForm';
import { PartList } from './PartList';

const useApi = () => useMemo(() => partsApi(), []);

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
