'use client';

import { useMemo } from 'react';
import { registryApi } from '../../lib/registry-api';
import { Modules } from './Modules';

/** The Settings Modules screen wired to the API of the browser. */
export function ModulesPage() {
  const api = useMemo(() => registryApi(), []);
  return <Modules api={api} />;
}
