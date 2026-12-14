'use client';

import {
  STOCK_CARD_COLUMN_LABELS,
  STOCK_CARD_COLUMNS,
  STOCK_CARD_EXPORT_FORMATS,
  STOCK_CARD_FIRST_COLUMNS,
  STOCK_TX_LABELS,
  STOCK_TX_TYPES,
  type PartListItem,
  type StockCardExportFormat,
  type StockCardScope,
} from '@bmi/shared';
import { useState } from 'react';
import type { PartsApi } from '../../lib/parts-api';
import { Button } from '../kit/Button';
import { Icon } from '../kit/Icon';
import { Field, Panel, Refusal } from '../kit/SidePanel';
import { useExport } from '../kit/use-export';
import { partOption } from './part-format';
import { PeriodFields, periodQuery, periodRefusal, type Period } from './PeriodFields';

const TITLE = 'Export stock card';
const SCOPES: readonly (readonly [StockCardScope, string])[] = [
  ['part', 'One part'],
  ['category', 'One category'],
  ['all', 'All parts'],
];

/** REQ-INV-008, DEC-180: what the file holds; it starts with the part and the period of the page. */
export function StockCardExport({
  api,
  parts,
  partId,
  period: shown,
  onClose,
}: {
  api: Pick<PartsApi, 'exportStockCards'>;
  parts: readonly PartListItem[];
  partId: number;
  period: Period;
  onClose: () => void;
}) {
  const categories = [...new Set(parts.flatMap(({ category }) => category ?? []))].sort();
  const [scope, setScope] = useState<StockCardScope>('part');
  const [chosenPart, setChosenPart] = useState(partId);
  const [category, setCategory] = useState(categories[0] ?? '');
  const [format, setFormat] = useState<StockCardExportFormat>('xlsx');
  const [period, setPeriod] = useState(shown);
  const [types, setTypes] = useState<ReadonlySet<string>>(new Set(STOCK_TX_TYPES));
  const [columns, setColumns] = useState<ReadonlySet<string>>(new Set(STOCK_CARD_FIRST_COLUMNS));
  const { busy, refusal, run } = useExport(onClose);

  const wrongPeriod = periodRefusal(period);
  const ready = !wrongPeriod && types.size > 0 && (scope !== 'category' || category !== '');
  const submit = () => {
    if (!ready) return;
    void run(() =>
      api.exportStockCards({
        scope,
        ...(scope === 'part' ? { partId: chosenPart } : {}),
        ...(scope === 'category' ? { category } : {}),
        ...periodQuery(period),
        types: STOCK_TX_TYPES.filter((type) => types.has(type)).join(','),
        columns: STOCK_CARD_COLUMNS.filter((column) => columns.has(column)).join(','),
        format,
      }),
    );
  };

  return (
    <Panel label={TITLE} onClose={onClose} onSubmit={submit}>
      <h2 className="panel-heading">{TITLE}</h2>
      <Field label="What to export">
        {(id) => (
          <select
            id={id}
            className="input"
            autoFocus
            value={scope}
            onChange={(event) => setScope(event.target.value as StockCardScope)}
          >
            {SCOPES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      {scope === 'part' && (
        <Field label="Part">
          {(id) => (
            <select
              id={id}
              className="input"
              value={chosenPart}
              onChange={(event) => setChosenPart(Number(event.target.value))}
            >
              {parts.map((part) => (
                <option key={part.id} value={part.id}>
                  {partOption(part)}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      {scope === 'category' && (
        <Field label="Category">
          {(id) => (
            <select
              id={id}
              className="input"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              {categories.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <Field label="Format">
        {(id) => (
          <select
            id={id}
            className="input"
            value={format}
            onChange={(event) => setFormat(event.target.value as StockCardExportFormat)}
          >
            {STOCK_CARD_EXPORT_FORMATS.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <fieldset className="checks tight">
        <legend>Period</legend>
        <div className="period-pair">
          <PeriodFields period={period} onChange={setPeriod} />
        </div>
      </fieldset>
      <Checks
        legend="Transaction types"
        options={STOCK_TX_TYPES.map((type) => [type, `${type} · ${STOCK_TX_LABELS[type]}`])}
        chosen={types}
        onChange={setTypes}
      />
      {types.size < STOCK_TX_TYPES.length && (
        <p className="small muted">The opening and closing balance still count every type.</p>
      )}
      <Checks
        legend="Columns"
        options={STOCK_CARD_COLUMNS.map((column) => [column, STOCK_CARD_COLUMN_LABELS[column]])}
        chosen={columns}
        onChange={setColumns}
      />
      <p className="small muted">
        SKU, part, unit, date, type and balance are always in the file, with the opening and the
        closing balance. The export is logged.
      </p>
      <Refusal message={wrongPeriod ?? refusal} />
      <div className="bar">
        <Button onClick={onClose}>Close</Button>
        <Button type="submit" variant="primary" disabled={busy || !ready}>
          <Icon name="download" size={16} />
          Export
        </Button>
      </div>
    </Panel>
  );
}

/** Two columns of checkboxes under one legend. */
function Checks({
  legend,
  options,
  chosen,
  onChange,
}: {
  legend: string;
  options: readonly (readonly [code: string, label: string])[];
  chosen: ReadonlySet<string>;
  onChange: (chosen: ReadonlySet<string>) => void;
}) {
  const toggle = (code: string) => {
    const next = new Set(chosen);
    if (!next.delete(code)) next.add(code);
    onChange(next);
  };
  return (
    <fieldset className="checks tight">
      <legend>{legend}</legend>
      <div className="check-pair">
        {options.map(([code, label]) => (
          <label key={code} className="check">
            <input type="checkbox" checked={chosen.has(code)} onChange={() => toggle(code)} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
