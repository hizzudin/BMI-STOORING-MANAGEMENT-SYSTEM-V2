'use client';

import {
  formatRupiah,
  GrCorrectionRequestSchema,
  lineTotal,
  parseDecimal,
  priceProblem,
  quantityText,
  typedPrice,
  type GoodsReceipt,
  type GoodsReceiptLine,
} from '@bmi/shared';
import { useEffect, useRef, useState } from 'react';
import type { ReceiptsApi } from '../../lib/receipts-api';
import { useUploadQueue, useUploads } from '../files/UploadProvider';
import { Button } from '../kit/Button';
import { Icon } from '../kit/Icon';
import { Field, Refusal } from '../kit/SidePanel';
import { useLeaveGuard } from '../kit/useLeaveGuard';
import { PageHead } from '../shell/AppShell';
import { useCapabilities } from '../shell/capabilities';
import { CellInput, CheckedField } from './CheckedField';
import { InvoiceFile } from './InvoiceFile';
import { figuresOf, plainFigure, quantityOf, wholeProblem, type Problems } from './receipt-draft';
import { useRequestKey } from './useRequestKey';

type Api = Pick<ReceiptsApi, 'get' | 'correct'>;

/** REQ-INV-005, DEC-179 (4): one line of a posted receipt, its quantity, its unit price or both. */
export function ReceiptCorrection({
  api,
  id,
  navigate,
}: {
  api: Api;
  id: number;
  navigate: (path: string) => void;
}) {
  const [receipt, setReceipt] = useState<GoodsReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void api.get(id).then((outcome) => {
      if (!current) return;
      if (outcome.ok) setReceipt(outcome.data.receipt);
      else setError(outcome.message);
    });
    return () => {
      current = false;
    };
  }, [api, id]);

  const [first] = receipt?.lines ?? [];
  const refusal =
    receipt?.status === 'Draft'
      ? `${receipt.number} is a draft: edit it instead of correcting it.`
      : receipt && !(first && receipt.allowedActions.includes('correct'))
        ? 'This Goods Receipt cannot be corrected.'
        : error;
  return (
    <>
      <PageHead
        crumb={`Inventory / ${receipt?.number ?? 'Goods Receipts'}`}
        title="GR correction"
      />
      <Refusal message={refusal} />
      {!receipt && !error && <p className="muted">Loading…</p>}
      {receipt && first && !refusal && (
        <CorrectionForm api={api} receipt={receipt} first={first} navigate={navigate} />
      )}
    </>
  );
}

/** The name of a line; the same part on two lines also gets its place in the receipt (DEC-176). */
function lineLabel(lines: readonly GoodsReceiptLine[], index: number): string {
  const line = lines[index];
  if (!line) return '';
  const twice = lines.filter(({ sku }) => sku === line.sku).length > 1;
  return `${line.partName} · ${line.sku}${twice ? ` · line ${index + 1}` : ''}`;
}

const figuresNow = (line: GoodsReceiptLine) => ({
  quantity: plainFigure(line.quantity),
  unitPrice: plainFigure(line.unitPrice),
});

function CorrectionForm({
  api,
  receipt,
  first,
  navigate,
}: {
  api: Api;
  receipt: GoodsReceipt;
  first: GoodsReceiptLine;
  navigate: (path: string) => void;
}) {
  const [line, setLine] = useState(first);
  const [now, setNow] = useState(() => figuresNow(first));
  const [reason, setReason] = useState('');
  const [problems, setProblems] = useState<Problems>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Post correction was pressed while the file was still on its way (REQ-FUP-006). */
  const [waiting, setWaiting] = useState(false);
  const guard = useLeaveGuard();
  const { setDirty } = guard;
  const keyFor = useRequestKey();
  const mayUpload = useCapabilities().has('files.upload');
  const queue = useUploadQueue();
  const slot = `gr-correction-${receipt.id}`;
  const file = useUploads().find((item) => item.slot === slot);
  const form = useRef<HTMLDivElement>(null);
  const focusProblem = useRef(false);
  const sending = useRef(false);
  const page = `/inventory/receipts/${receipt.id}`;

  /** Any change also stops the waiting, so nothing half typed is sent by itself. */
  const changed = (field?: string) => {
    setDirty(true);
    setWaiting(false);
    setError(null);
    setProblems((all) =>
      Object.fromEntries(Object.entries(all).filter(([name]) => name !== field)),
    );
  };

  const choose = (id: number) => {
    const next = receipt.lines.find((one) => one.id === id);
    if (!next) return;
    changed();
    setProblems({});
    setLine(next);
    setNow(figuresNow(next));
  };

  const leave = () => {
    if (file) queue.remove(file.localId);
    setDirty(false);
    navigate(page);
  };

  const request = () => {
    const parsed = GrCorrectionRequestSchema.safeParse({
      lineId: line.id,
      quantity: quantityOf(now.quantity),
      unitPrice: typedPrice(now.unitPrice),
      reason,
      invoiceFileId: file?.file?.id ?? null,
      version: receipt.version,
    });
    const found: Problems = {};
    for (const { path, message } of parsed.error?.issues ?? []) {
      found[String(path[0])] ??= message;
    }
    const price = priceProblem(now.unitPrice);
    if (price) found.unitPrice = price;
    const whole = wholeProblem(line.sku, line.unit, now.quantity);
    if (whole) found.quantity = whole;
    return { found, body: parsed.data };
  };

  const post = async () => {
    if (sending.current) return;
    setError(null);
    const { found, body } = request();
    setProblems(found);
    if (!body || Object.keys(found).length > 0) {
      focusProblem.current = true;
      return;
    }
    const same = (a: string, b: string | null) => b !== null && parseDecimal(a).eq(b);
    if (same(body.quantity, line.quantity) && same(body.unitPrice, line.unitPrice)) {
      return setError('Change the quantity or the unit price.');
    }
    if (file?.state === 'attention') {
      return setError('The corrected invoice was not sent. Remove it, or add it again.');
    }
    if (file?.state === 'progress') return setWaiting(true);
    sending.current = true;
    setBusy(true);
    const outcome = await api.correct(receipt.id, body, keyFor([receipt.id, body]));
    sending.current = false;
    setBusy(false);
    if (outcome.ok) leave();
    else setError(outcome.message);
  };

  useEffect(() => {
    if (!focusProblem.current) return;
    focusProblem.current = false;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  });

  // The file is no longer on its way: post once, or say why not; without a file there is no post.
  useEffect(() => {
    if (!waiting || file?.state === 'progress') return;
    setWaiting(false);
    if (file) void post();
  });

  const was = { quantity: line.quantity, unitPrice: line.unitPrice };
  return (
    <div ref={form}>
      <div className="grid g2 top vehicle-body">
        <section className="card white">
          <h2>Correction of {receipt.number}</h2>
          <Field label="Line to correct">
            {(id) => (
              <select
                id={id}
                className="input"
                value={line.id}
                onChange={(event) => choose(Number(event.target.value))}
              >
                {receipt.lines.map((one, index) => (
                  <option key={one.id} value={one.id}>
                    {lineLabel(receipt.lines, index)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="table-wrap">
            <table className="table receipt-lines">
              <thead>
                <tr>
                  <th>
                    <span className="sr-only">Figure</span>
                  </th>
                  <th className="num">Was</th>
                  <th className="num">Now</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Quantity</td>
                  <td className="num">
                    {line.quantity === null ? '—' : quantityText(line.quantity, line.unit)}
                  </td>
                  <td className="num">
                    <CellInput
                      label="Quantity now"
                      inputMode="decimal"
                      problem={problems.quantity}
                      value={now.quantity}
                      onValue={(quantity) => {
                        changed('quantity');
                        setNow((figures) => ({ ...figures, quantity }));
                      }}
                    />
                  </td>
                </tr>
                <tr>
                  <td>Unit price</td>
                  <td className="num">
                    {line.unitPrice === null ? '—' : formatRupiah(line.unitPrice)}
                  </td>
                  <td className="num">
                    <CellInput
                      label="Unit price now"
                      inputMode="decimal"
                      problem={problems.unitPrice}
                      value={now.unitPrice}
                      onValue={(unitPrice) => {
                        changed('unitPrice');
                        setNow((figures) => ({ ...figures, unitPrice }));
                      }}
                    />
                  </td>
                </tr>
                <tr>
                  <td>Total</td>
                  <td className="num">{formatRupiah(lineTotal(was))}</td>
                  <td className="num">{formatRupiah(lineTotal(figuresOf(now)))}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="vehicle-body">
            <CheckedField label="Reason" problem={problems.reason}>
              {(field) => (
                <textarea
                  {...field}
                  className="input"
                  rows={2}
                  value={reason}
                  onChange={(event) => {
                    changed('reason');
                    setReason(event.target.value);
                  }}
                />
              )}
            </CheckedField>
          </div>
        </section>
        <div>
          {mayUpload && <InvoiceFile slot={slot} item={file} onChange={() => changed()} />}
          <div className={mayUpload ? 'note vehicle-body' : 'note'} role="note">
            <Icon name="box" size={18} />
            <div>
              Posting changes stock and average cost at once, without approval. A posted correction
              cannot be edited: post another one.
            </div>
          </div>
        </div>
      </div>
      <div className="bar">
        <Refusal message={error} />
        <span className="grow" />
        <Button disabled={busy} onClick={() => guard.leave(leave)}>
          Cancel
        </Button>
        <Button
          variant="primary"
          disabled={busy || waiting}
          aria-busy={busy || waiting}
          onClick={() => void post()}
        >
          {waiting ? 'Sending when the file finishes…' : 'Post correction'}
        </Button>
      </div>
      {guard.dialog}
    </div>
  );
}
