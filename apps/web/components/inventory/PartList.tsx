'use client';

import {
  formatRupiah,
  formatShortRupiah,
  quantityText,
  roundHalfUp,
  type PartListItem,
  type PartListResponse,
  type PartStockCardsResponse,
} from '@bmi/shared';
import { useEffect, useState } from 'react';
import type { Outcome } from '../../lib/auth-api';
import type { PartsApi } from '../../lib/parts-api';
import { DataTable, type Column } from '../kit/DataTable';
import { Icon } from '../kit/Icon';
import { Refusal } from '../kit/SidePanel';
import { StatusPill } from '../kit/StatusPill';
import { PageHead } from '../shell/AppShell';
import { latestOf, PART_TONES } from './part-format';

/** A number column: sorted by number, filtered by the text on the screen (specs/design.md 5.39). */
const numeric = (
  key: string,
  label: string,
  value: (part: PartListItem) => string,
  text: (part: PartListItem) => string,
  align?: 'end',
): Column<PartListItem> => ({
  key,
  label,
  align,
  value: (part) => Number(value(part)),
  filterText: text,
  render: text,
});

const COLUMNS: Column<PartListItem>[] = [
  { key: 'sku', label: 'SKU', value: (p) => p.sku, searchable: true },
  {
    key: 'name',
    label: 'Part',
    value: (p) => p.name,
    searchable: true,
    render: (p) => (
      <a className="b part-name" href={`/inventory/${p.id}`}>
        {p.name}
      </a>
    ),
  },
  numeric(
    'stock',
    'Stock',
    (p) => p.quantity,
    (p) => quantityText(p.quantity, p.unit),
    'end',
  ),
  numeric(
    'reorder',
    'Reorder',
    (p) => p.reorderPoint,
    (p) => quantityText(p.reorderPoint, p.unit),
    'end',
  ),
  numeric(
    'cost',
    'Avg cost',
    (p) => p.averageCost,
    (p) => formatRupiah(roundHalfUp(p.averageCost, 0)),
  ),
  {
    key: 'status',
    label: 'Status',
    value: (p) => p.status,
    render: (p) => <StatusPill tone={PART_TONES[p.status]}>{p.status}</StatusPill>,
  },
];

/**
 * REQ-INV-001: the catalog with the stock card of the selected part beside it; selecting a row never
 * leaves the page (C-07). DEC-178 (1): the Goods Receipt, Tyres, tabs and stock card controls come
 * with their tasks.
 */
export function PartList({ api }: { api: PartsApi }) {
  const [page, setPage] = useState<PartListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);

  useEffect(() => {
    void api.list().then((outcome) => {
      if (outcome.ok) setPage(outcome.data);
      else setError(outcome.message);
    });
  }, [api]);

  const selected = page?.parts.find((part) => part.id === chosen) ?? page?.parts[0];

  return (
    <>
      <PageHead
        title="Inventory"
        actions={
          page?.allowedActions.includes('create') && (
            <a className="btn btn-secondary" href="/inventory/new">
              <Icon name="plus" size={16} />
              Add part
            </a>
          )
        }
      />
      <Refusal message={error} />
      {page && (
        <>
          <Summary {...page.summary} />
          {selected ? (
            <div className="grid g2 top">
              <DataTable
                rows={page.parts}
                columns={COLUMNS}
                rowKey={(part) => String(part.id)}
                selectedKey={String(selected.id)}
                onSelect={(part) => setChosen(part.id)}
              />
              <StockCard api={api} part={selected} />
            </div>
          ) : (
            <p className="muted">No parts yet.</p>
          )}
        </>
      )}
    </>
  );
}

function Summary({ active, belowReorder, outOfStock, stockValue }: PartListResponse['summary']) {
  const figures = [
    { icon: 'box', tone: '', label: 'Parts in the catalog', value: active },
    { icon: 'alert', tone: 'a', label: 'Below reorder point', value: belowReorder },
    { icon: 'close', tone: 'r', label: 'Out of stock', value: outOfStock },
    { icon: 'reports', tone: '', label: 'Stock value', value: formatShortRupiah(stockValue) },
  ] as const;
  return (
    <dl className="grid g4 metrics">
      {figures.map(({ icon, tone, label, value }) => (
        <div key={label} className="card metric">
          <span className={`dot ${tone}`}>
            <Icon name={icon} size={20} />
          </span>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The latest movements of one part, newest first. */
function StockCard({ api, part }: { api: PartsApi; part: PartListItem }) {
  const [answer, setAnswer] = useState<{
    id: number;
    outcome: Outcome<PartStockCardsResponse>;
  } | null>(null);

  useEffect(() => {
    let current = true;
    void api.stockCards(part.id).then((outcome) => {
      if (current) setAnswer({ id: part.id, outcome });
    });
    return () => {
      current = false;
    };
  }, [api, part.id]);

  const title = `Stock card · ${part.name}`;
  const outcome = answer?.id === part.id ? answer.outcome : null;
  const moved = (quantity: string) =>
    Number(quantity) === 0 ? '' : quantityText(quantity, part.unit);
  return (
    <section className="card white" aria-label={title}>
      <h2>
        <span className="circle-ic">
          <Icon name="clock" size={18} />
        </span>
        {title}
      </h2>
      {outcome && !outcome.ok && <Refusal message={outcome.message} />}
      {outcome?.ok && outcome.data.cards.length === 0 && (
        <p className="small muted">No stock movements yet.</p>
      )}
      {outcome?.ok && outcome.data.cards.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Document</th>
                <th className="num">In</th>
                <th className="num">Out</th>
                <th className="num">Balance</th>
              </tr>
            </thead>
            <tbody>
              {outcome.data.cards.map((card) => (
                <tr key={card.id}>
                  <td>{card.date}</td>
                  <td>{card.type}</td>
                  <td>{card.documentNumber}</td>
                  <td className="num">{moved(card.qtyIn)}</td>
                  <td className="num">{moved(card.qtyOut)}</td>
                  <td className="num">{quantityText(card.balanceAfter, part.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {outcome?.ok && latestOf(outcome.data.total) && (
        <p className="small muted">{latestOf(outcome.data.total)}</p>
      )}
    </section>
  );
}
