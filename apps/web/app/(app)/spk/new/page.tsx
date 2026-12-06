import { NewSpkPage } from '../../../../components/spk/SpkPages';

const idOf = (text?: string) => (text && /^\d+$/.test(text) ? Number(text) : null);

// REQ-SPK-001, C-11: Create SPK, blank or with the vehicle of ?vehicle= (spk.create). TASK-208
// (DEC-163): ?preset= starts from that preset; ?from=presets returns to SPK presets.
export default async function NewSpkRoute({
  searchParams,
}: {
  searchParams: Promise<{ vehicle?: string; preset?: string; from?: string }>;
}) {
  const { vehicle, preset, from } = await searchParams;
  return (
    <NewSpkPage
      vehicleId={idOf(vehicle)}
      presetId={idOf(preset)}
      fromPresets={from === 'presets'}
    />
  );
}
