'use client';

import {
  formatRupiah,
  quantityText,
  roundHalfUp,
  StockCardQuerySchema,
  type PartListItem,
  type PartListResponse,
  type StockCardsResponse,
} from '@bmi/shared';
import { useEffect, useState } from 'react';
import type { Outcome } from '../../lib/auth-api';
import { PART_MISSING, type PartsApi } from '../../lib/parts-api';
import { Button } from '../kit/Button';
import { Icon } from '../kit/Icon';
import { Pager } from '../kit/Pager';
import { Refusal } from '../kit/SidePanel';
import { useCapabilities } from '../shell/capabilities';
import { Figures } from './Figures';
import { InventoryHead } from './InventoryHead';
import { movedText, partOption, stockCardPath } from './part-format';
import { PeriodFields, periodQuery, type Period } from './PeriodFields';
import { RecordLink } from './RecordLink';
import { StockCardExport } from './StockCardExport';

const COLUMNS = 9;

/**
 * REQ-INV-007: the stock card of one part, newest first, narrowed to a period of posting days.
 * `partId` comes from the address: null without one, NaN when it is no number.
 */
export function StockCardPage({
  api,
  partId,
  navigate,
}: {
  api: PartsApi;
  partId: number | null;
  navigate: (path: string) => void;
}) {
  const [page, setPage] = useState<PartListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>({ from: '', to: '' });
  const [pageSize, setPageSize] = useState(20);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    void api.list().then((outcome) => {
      if (outcome.ok) setPage(outcome.data);
      else setError(outcome.message);
    });
  }, [api]);

  const may = (action: PartListResponse['allowedActions'][number]) =>
    page?.allowedActions.includes(action) ?? false;
  const part = partId === null ? page?.parts[0] : page?.parts.find(({ id }) => id === partId);
  const checked = StockCardQuerySchema.safeParse(periodQuery(period));
  return (
    <>
      <InventoryHead tab="card" addPart={may('create')} receive={may('receive')} />
      <Refusal message={error} />
      {page?.parts.length === 0 && <p className="muted">No parts yet.</p>}
      {page && page.parts.length > 0 && (
        <div className="bar bar-start list-filters">
          <select
            className="input auto"
            aria-label="Part"
            value={part?.id ?? ''}
            onChange={(event) => navigate(stockCardPath(Number(event.target.value)))}
          >
            {!part && (
              <option value="" disabled>
                Choose a part
              </option>
            )}
            {page.parts.map((item) => (
              <option key={item.id} value={item.id}>
                {partOption(item)}
              </option>
            ))}
          </select>
          <PeriodFields period={period} onChange={setPeriod} />
          <span className="grow" />
          {part && may('export') && (
            <Button onClick={() => setExporting(true)}>
              <Icon name="download" size={16} />
              Export
            </Button>
          )}
        </div>
      )}
      {page && page.parts.length > 0 && !part && <Refusal message={PART_MISSING} />}
      {part && (
        <>
          <PartFigures part={part} />
          {checked.success ? (
            <Movements
              // Another part, period or page size starts again at page 1, without the old answer.
              key={[part.id, period.from, period.to, pageSize].join()}
              api={api}
              part={part}
              period={period}
              pageSize={pageSize}
              onPageSize={setPageSize}
            />
          ) : (
            <Refusal message={checked.error.issues[0]?.message ?? null} />
          )}
        </>
      )}
      {page && part && exporting && (
        <StockCardExport
          api={api}
          parts={page.parts}
          partId={part.id}
          period={period}
          onClose={() => setExporting(false)}
        />
      )}
    </>
  );
}

function PartFigures({ part }: { part: PartListItem }) {
  const { unit } = part;
  const cost = formatRupiah(roundHalfUp(part.averageCost, 0));
  return (
    <Figures
      columns={5}
      figures={[
        { icon: 'box', label: 'On hand', value: quantityText(part.quantity, unit) },
        { icon: 'alert', label: 'Reorder point', value: quantityText(part.reorderPoint, unit) },
        { icon: 'reports', label: 'Average cost', value: cost },
        { icon: 'pin', label: 'Rack', value: part.rack ?? '—' },
        { icon: 'check', label: 'Status', value: part.status },
      ]}
    />
  );
}

function Movements({
  api,
  part,
  period,
  pageSize,
  onPageSize,
}: {
  api: PartsApi;
  part: PartListItem;
  period: Period;
  pageSize: number;
  onPageSize: (pageSize: number) => void;
}) {
  const [page, setPage] = useState(1);
  const [outcome, setOutcome] = useState<Outcome<StockCardsResponse> | null>(null);
  const capabilities = useCapabilities();
  const { id, unit } = part;
  const { from, to } = period;

  useEffect(() => {
    let current = true;
    void api.stockCards(id, { ...periodQuery({ from, to }), page, pageSize }).then((answer) => {
      if (current) setOutcome(answer);
    });
    return () => {
      current = false;
    };
  }, [api, id, from, to, page, pageSize]);

  if (!outcome) return <p className="muted">Loading…</p>;
  if (!outcome.ok) return <Refusal message={outcome.message} />;
  const { cards, pagination } = outcome.data;
  return (
    <>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Document</th>
              <th>SPK</th>
              <th>Vehicle</th>
              <th className="num">In</th>
              <th className="num">Out</th>
              <th className="num">Balance</th>
              <th>User</th>
            </tr>
          </thead>
          <tbody>
            {cards.map((card) => (
              <tr key={card.id}>
                <td>{card.date}</td>
                <td>{card.type}</td>
                <td>{card.documentNumber}</td>
                <td>
                  {card.spk ? (
                    <RecordLink
                      may={capabilities.has('spk.view')}
                      href={`/spk/${card.spk.id}`}
                      text={card.spk.number}
                    />
                  ) : (
                    '—'
                  )}
                </td>
                <td>
                  {card.vehicle ? (
                    <RecordLink
                      may={capabilities.has('vehicle.view')}
                      href={`/vehicles/${card.vehicle.id}`}
                      text={card.vehicle.plate}
                    />
                  ) : (
                    '—'
                  )}
                </td>
                <td className="num">{movedText(card.qtyIn, unit)}</td>
                <td className="num">{movedText(card.qtyOut, unit)}</td>
                <td className="num">{quantityText(card.balanceAfter, unit)}</td>
                <td>{card.userName}</td>
              </tr>
            ))}
            {cards.length === 0 && (
              <tr>
                <td colSpan={COLUMNS} className="muted">
                  {from || to ? 'No stock movements in this period.' : 'No stock movements yet.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pager pagination={pagination} onPage={setPage} onPageSize={onPageSize} />
    </>
  );
}
