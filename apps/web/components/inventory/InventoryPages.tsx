'use client';

import { useMemo } from 'react';
import { partsApi } from '../../lib/parts-api';
import { PartDetail } from './PartDetail';
import { PartList } from './PartList';

const useApi = () => useMemo(() => partsApi(), []);

/** Inventory wired to the API of the browser. */
export function PartListPage() {
  return <PartList api={useApi()} />;
}

export function PartDetailPage({ id }: { id: number }) {
  return <PartDetail api={useApi()} id={id} />;
}
