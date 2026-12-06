'use client';

import { useMemo } from 'react';
import { spkPresetsApi } from '../../lib/spk-presets-api';
import { SpkPresets } from './SpkPresets';

/** SPK presets wired to the API of the browser. */
export function SpkPresetsPage() {
  const api = useMemo(() => spkPresetsApi(), []);
  return <SpkPresets api={api} />;
}
