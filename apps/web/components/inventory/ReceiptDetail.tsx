'use client';

import {
  formatDateTimeWib,
  formatRupiah,
  quantityText,
  type GoodsReceipt,
  type GrCorrection,
  type StoredFile,
} from '@bmi/shared';
import { useEffect, useState } from 'react';
import type { ReceiptsApi } from '../../lib/receipts-api';
import { PhotoViewer } from '../files/PhotoViewer';
import { Button } from '../kit/Button';
import { Icon } from '../kit/Icon';
import { Refusal } from '../kit/SidePanel';
import { PageHead } from '../shell/AppShell';
import { ReceiptPill } from './ReceiptPill';

const TO_THE_MINUTE = 16;

/** REQ-INV-004, REQ-INV-005, DEC-179 (5): a posted receipt with its corrected figures. */
export function ReceiptDetail({
  api,
  id,
  replace,
}: {
  api: Pick<ReceiptsApi, 'get'>;
  id: number;
  replace: (path: string) => void;
}) {
  const [receipt, setReceipt] = useState<GoodsReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void api.get(id).then((outcome) => {
      if (!current) return;
      if (!outcome.ok) setError(outcome.message);
      else if (outcome.data.receipt.status === 'Draft') replace(`/inventory/receipts/${id}/edit`);
      else setReceipt(outcome.data.receipt);
    });
    return () => {
      current = false;
    };
  }, [api, id, replace]);

  const back = (
    <a className="btn btn-secondary" href="/inventory/receipts">
      Back to Goods Receipts
    </a>
  );
  if (!receipt) {
    return (
      <>
        <PageHead crumb="Inventory / Goods Receipts" title="Goods Receipt" actions={back} />
        <Refusal message={error} />
        {!error && <p className="muted">Loading…</p>}
      </>
    );
  }
  return (
    <>
      <PageHead
        crumb="Inventory / Goods Receipts"
        title={receipt.number}
        status={<ReceiptPill status={receipt.status} />}
        actions={
          <>
            {back}
            <Button onClick={() => window.print()}>
              <Icon name="print" size={16} />
              Print
            </Button>
          </>
        }
      />
      <div className="grid g2 top vehicle-body">
        <Items receipt={receipt} />
        <Facts receipt={receipt} />
      </div>
      {receipt.corrections.length > 0 && <Corrections corrections={receipt.corrections} />}
      {receipt.allowedActions.includes('correct') && (
        <div className="bar">
          <a className="btn btn-secondary" href={`/inventory/receipts/${receipt.id}/correct`}>
            <Icon name="swap" size={16} />
            GR correction
          </a>
        </div>
      )}
    </>
  );
}

function Items({ receipt }: { receipt: GoodsReceipt }) {
  return (
    <section className="card white" aria-label="Items">
      <h2>
        <span className="circle-ic">
          <Icon name="box" size={18} />
        </span>
        Items
      </h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Part</th>
              <th className="num">Qty</th>
              <th className="num">Price</th>
              <th>Expiry</th>
              <th>Rack</th>
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {receipt.lines.map((line) => (
              <tr key={line.id}>
                <td>
                  {line.partName}
                  <div className="small muted">{line.sku}</div>
                </td>
                <td className="num">
                  {line.quantity === null ? '—' : quantityText(line.quantity, line.unit)}
                </td>
                <td className="num">
                  {line.unitPrice === null ? '—' : formatRupiah(line.unitPrice)}
                </td>
                <td>{line.expiryDate ?? '—'}</td>
                <td>{line.rack ?? '—'}</td>
                <td className="num">{formatRupiah(line.total)}</td>
              </tr>
            ))}
            <tr className="b">
              <td colSpan={5}>Total</td>
              <td className="num">{formatRupiah(receipt.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Facts({ receipt }: { receipt: GoodsReceipt }) {
  const { posted } = receipt;
  const facts = [
    ['Date', receipt.receivedDate],
    ['Supplier', receipt.vendor?.name ?? '—'],
    ['PO number', receipt.poNumber ?? '—'],
    ['Invoice', receipt.invoiceNumber ?? '—'],
    ['Posted', posted ? `${formatDateTimeWib(new Date(posted.at))} · ${posted.byName}` : '—'],
  ];
  return (
    <section className="card white" aria-label="Receipt">
      <h2>
        <span className="circle-ic">
          <Icon name="spk" size={18} />
        </span>
        Receipt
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
  );
}

/** One figure when it did not change, else before → after. */
const change = (before: string, after: string) =>
  before === after ? after : `${before} → ${after}`;

function Corrections({ corrections }: { corrections: GrCorrection[] }) {
  const [viewing, setViewing] = useState<{ file: StoredFile; of: string } | null>(null);
  return (
    <section className="card white vehicle-body" aria-label="Corrections">
      <h2>
        <span className="circle-ic">
          <Icon name="swap" size={18} />
        </span>
        Corrections
      </h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>GRC</th>
              <th>Posted</th>
              <th>Part</th>
              <th className="num">Qty</th>
              <th className="num">Price</th>
              <th>Reason</th>
              <th>By</th>
              <th>Corrected invoice</th>
            </tr>
          </thead>
          <tbody>
            {corrections.map(({ file, ...one }) => (
              <tr key={one.id}>
                <td>{one.number}</td>
                <td>{formatDateTimeWib(new Date(one.postedAt)).slice(0, TO_THE_MINUTE)}</td>
                <td>{one.partName}</td>
                <td className="num">
                  {change(
                    quantityText(one.quantityBefore, one.unit),
                    quantityText(one.quantityAfter, one.unit),
                  )}
                </td>
                <td className="num">
                  {change(formatRupiah(one.priceBefore), formatRupiah(one.priceAfter))}
                </td>
                <td className="wrap">{one.reason}</td>
                <td>{one.byName}</td>
                <td>
                  {file ? (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setViewing({ file, of: one.number })}
                    >
                      Open file
                    </button>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {viewing && (
        <PhotoViewer
          files={[viewing.file]}
          start={0}
          context={{ step: viewing.of, slot: 'Corrected invoice' }}
          onClose={() => setViewing(null)}
        />
      )}
    </section>
  );
}
