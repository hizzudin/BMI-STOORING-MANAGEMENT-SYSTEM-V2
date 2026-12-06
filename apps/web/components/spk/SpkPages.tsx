'use client';

import type { SpkTab } from '@bmi/shared';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { spkPresetsApi } from '../../lib/spk-presets-api';
import { spksApi } from '../../lib/spks-api';
import { stepsApi } from '../../lib/steps-api';
import { CreateSpk } from './CreateSpk';
import { SpkDetail } from './SpkDetail';
import { SpkList } from './SpkList';

function useWiring() {
  const router = useRouter();
  const api = useMemo(() => spksApi(), []);
  const navigate = useMemo(() => (path: string) => router.push(path), [router]);
  return { api, navigate };
}

/** The SPK pages wired to the API of the browser. */
export function SpkListPage({ tab }: { tab?: SpkTab }) {
  return <SpkList api={useWiring().api} {...(tab ? { initialTab: tab } : {})} />;
}

export function SpkDetailPage({ id }: { id: number }) {
  const steps = useMemo(() => stepsApi(), []);
  return <SpkDetail {...useWiring()} steps={steps} id={id} />;
}

/** TASK-208: Create SPK reads the SPK presets for Start from preset and Save as preset. */
function usePresets() {
  return useMemo(() => spkPresetsApi(), []);
}

export function NewSpkPage({
  vehicleId,
  presetId,
  fromPresets,
}: {
  vehicleId: number | null;
  presetId: number | null;
  fromPresets: boolean;
}) {
  return (
    <CreateSpk
      {...useWiring()}
      presets={usePresets()}
      mode={{
        kind: 'new',
        vehicleId,
        ...(presetId === null ? {} : { presetId }),
        ...(fromPresets ? { from: 'presets' as const } : {}),
      }}
    />
  );
}

export function EditSpkPage({
  id,
  saved,
  fromPresets,
}: {
  id: number;
  saved: boolean;
  fromPresets: boolean;
}) {
  return (
    <CreateSpk
      {...useWiring()}
      presets={usePresets()}
      mode={{ kind: 'edit', id, saved, ...(fromPresets ? { from: 'presets' as const } : {}) }}
    />
  );
}
