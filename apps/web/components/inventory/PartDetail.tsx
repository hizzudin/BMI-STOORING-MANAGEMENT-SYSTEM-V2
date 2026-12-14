'use client';

import { formatNumber, quantityText, unitLabel, type PartDetailResponse } from '@bmi/shared';
import { useEffect, useState } from 'react';
import type { PartsApi } from '../../lib/parts-api';
import { Icon } from '../kit/Icon';
import { Refusal } from '../kit/SidePanel';
import { StatusPill } from '../kit/StatusPill';
import { PageHead } from '../shell/AppShell';
import { useCapabilities } from '../shell/capabilities';
import { latestOf, PART_TONES, stockCardPath } from './part-format';
import { RecordLink } from './RecordLink';

const COST_DECIMALS = 4;

/**
 * REQ-INV-001: one part with the SPKs that took it from stock. DEC-178 (1): the part item type
 * comes with its task.
 */
export function PartDetail({ api, id }: { api: PartsApi; id: number }) {
  const [page, setPage] = useState<PartDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.get(id).then((outcome) => {
      if (outcome.ok) setPage(outcome.data);
      else setError(outcome.message);
    });
  }, [api, id]);

  if (!page) {
    return (
      <>
        <PageHead crumb="Inventory" title="Part" />
        <Refusal message={error} />
      </>
    );
  }

  const { part, usedOn } = page;
  const amount = (quantity: string) => `${formatNumber(quantity)} ${unitLabel(part.unit)}`;
  const facts = [
    ['Quantity', amount(part.quantity)],
    ['Reorder point', amount(part.reorderPoint)],
    ['Moving average cost', `Rp ${formatNumber(part.averageCost, { decimals: COST_DECIMALS })}`],
    ['Rack', part.rack ?? '—'],
  ];
  return (
    <>
      <PageHead
        crumb="Inventory"
        title={part.name}
        status={<StatusPill tone={PART_TONES[part.status]}>{part.status}</StatusPill>}
        actions={
          <>
            <a className="btn btn-secondary" href="/inventory">
              Back to stock
            </a>
            <a className="btn btn-secondary" href={stockCardPath(part.id)}>
              Open stock card
            </a>
            {part.allowedActions.includes('edit') && (
              <a className="btn btn-primary" href={`/inventory/${part.id}/edit`}>
                Edit part
              </a>
            )}
          </>
        }
      />
      <p className="muted subline">
        {`${part.sku} · ${part.category ?? '—'} · ${part.brand ?? '—'}`}
      </p>
      <div className="grid g2 top vehicle-body">
        <section className="card white">
          <h2>
            <span className="circle-ic">
              <Icon name="box" size={18} />
            </span>
            Part
          </h2>
          <dl className="facts">
            {facts.map(([label, value]) => (
              <div key={label} className="kv-row">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="card white">
          <h2>
            <span className="circle-ic">
              <Icon name="spk" size={18} />
            </span>
            Used on
          </h2>
          <UsedOn usedOn={usedOn} unit={part.unit} />
        </section>
      </div>
    </>
  );
}

function UsedOn({
  usedOn,
  unit,
}: {
  usedOn: PartDetailResponse['usedOn'];
  unit: PartDetailResponse['part']['unit'];
}) {
  const capabilities = useCapabilities();
  if (usedOn.rows.length === 0) return <p className="small muted">Not used yet.</p>;
  return (
    <>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>SPK</th>
              <th>Vehicle</th>
              <th className="num">Qty</th>
              <th>Date</th>
            </tr>
          </thead>
          <tbody>
            {usedOn.rows.map((row) => (
              <tr key={row.spkId}>
                <td>
                  <RecordLink
                    may={capabilities.has('spk.view')}
                    href={`/spk/${row.spkId}`}
                    text={row.spkNumber}
                  />
                </td>
                <td>
                  <RecordLink
                    may={capabilities.has('vehicle.view')}
                    href={`/vehicles/${row.vehicleId}`}
                    text={row.licensePlate}
                  />
                </td>
                <td className="num">{quantityText(row.quantity, unit)}</td>
                <td>{row.date}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {latestOf(usedOn.total) && <p className="small muted">{latestOf(usedOn.total)}</p>}
    </>
  );
}
