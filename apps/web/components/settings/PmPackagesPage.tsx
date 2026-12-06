'use client';

import { useMemo } from 'react';
import { pmPackagesApi } from '../../lib/pm-packages-api';
import { PmPackages } from './PmPackages';

/** PM packages wired to the API of the browser. */
export function PmPackagesPage() {
  const api = useMemo(() => pmPackagesApi(), []);
  return <PmPackages api={api} />;
}
