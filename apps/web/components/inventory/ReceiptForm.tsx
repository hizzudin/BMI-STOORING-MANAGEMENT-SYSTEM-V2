'use client';

import {
  formatRupiah,
  formatTimeWib,
  wibCalendarDay,
  type GoodsReceipt,
  type GoodsReceiptSaved,
  type GoodsReceiptSavedResponse,
  type PartListItem,
  type VendorOptionsResponse,
} from '@bmi/shared';
import { useEffect, useRef, useState } from 'react';
import type { Outcome } from '../../lib/auth-api';
import type { PartsApi } from '../../lib/parts-api';
import type { ReceiptsApi } from '../../lib/receipts-api';
import type { VendorsApi } from '../../lib/vendors-api';
import { Button } from '../kit/Button';
import { ConfirmDialog } from '../kit/ConfirmDialog';
import { Icon } from '../kit/Icon';
import { Field, Refusal } from '../kit/SidePanel';
import { useLeaveGuard } from '../kit/useLeaveGuard';
import { PageHead } from '../shell/AppShell';
import { CellInput, CheckedField } from './CheckedField';
import { PartSearch } from './PartSearch';
import {
  draftOfReceipt,
  draftRequest,
  lineOfPart,
  postRequest,
  totalOf,
  totalOfLine,
  type Problems,
  type ReceiptDraft,
  type ReceiptLineDraft,
} from './receipt-draft';
import { ReceiptPill } from './ReceiptPill';
import { useRequestKey } from './useRequestKey';

const LIST = '/inventory/receipts';
const TO_THE_MINUTE = 5;

type HeadField = Exclude<keyof ReceiptDraft, 'lines'>;
interface Choices {
  parts: PartListItem[];
  vendors: { id: number; label: string }[];
}

/** DEC-179 (9): active suppliers and shops by name; a draft keeps a supplier deactivated since. */
function vendorChoices(
  vendors: VendorOptionsResponse['vendors'],
  kept: GoodsReceipt['vendor'],
): Choices['vendors'] {
  const choices = vendors
    .filter((vendor) => vendor.kind === 'Supplier' || vendor.kind === 'Shop')
    .map(({ id, name }) => ({ id, label: name }));
  if (kept && !choices.some((one) => one.id === kept.id)) {
    choices.push({ id: kept.id, label: kept.isActive ? kept.name : `${kept.name} (inactive)` });
  }
  return choices.sort((a, b) => a.label.localeCompare(b.label));
}

const newDraft = (): ReceiptDraft => ({
  receivedDate: wibCalendarDay(new Date()),
  vendorId: '',
  poNumber: '',
  invoiceNumber: '',
  lines: [],
});

/**
 * REQ-INV-004, DEC-179: New Goods Receipt and a saved draft. Post receipt raises stock and average
 * cost at once; a form that was never saved becomes a draft first, as Create SPK does.
 */
export function ReceiptForm({
  api,
  parts,
  vendors,
  id,
  navigate,
  setAddress,
}: {
  api: ReceiptsApi;
  parts: Pick<PartsApi, 'list'>;
  vendors: Pick<VendorsApi, 'options'>;
  /** The draft to open, or null for a new receipt. */
  id: number | null;
  navigate: (path: string) => void;
  /** Changes the address without leaving the page. */
  setAddress: (path: string) => void;
}) {
  const [choices, setChoices] = useState<Choices | null>(null);
  const [saved, setSaved] = useState<GoodsReceiptSaved | null>(null);
  const [draft, setDraft] = useState<ReceiptDraft>(newDraft);
  const [problems, setProblems] = useState<Problems>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const guard = useLeaveGuard();
  const { setDirty } = guard;
  const keyFor = useRequestKey();
  const form = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const edits = useRef(0);
  const sending = useRef(false);
  /** What gets the focus once it is on the page. */
  const focusNext = useRef<string | null>(null);

  useEffect(() => {
    let current = true;
    void Promise.all([parts.list(), vendors.options(), id === null ? null : api.get(id)]).then(
      ([catalog, options, one]) => {
        if (!current) return;
        // The receipt first: its own sentence says more than that of a list.
        if (one && !one.ok) return setLoadError(one.message);
        if (!catalog.ok) return setLoadError(catalog.message);
        if (!options.ok) return setLoadError(options.message);
        const receipt = one?.data.receipt ?? null;
        if (receipt) {
          setSaved(receipt);
          setDraft(draftOfReceipt(receipt));
        }
        setChoices({
          parts: catalog.data.parts,
          vendors: vendorChoices(options.data.vendors, receipt?.vendor ?? null),
        });
      },
    );
    return () => {
      current = false;
    };
  }, [api, parts, vendors, id]);

  useEffect(() => {
    if (!focusNext.current) return;
    form.current?.querySelector<HTMLElement>(focusNext.current)?.focus();
    focusNext.current = null;
  });

  const head = (
    <PageHead
      crumb="Inventory / Goods Receipts"
      title={saved?.number ?? (id === null ? 'New Goods Receipt' : 'Goods Receipt')}
      status={saved && <ReceiptPill status={saved.status} />}
      actions={
        saved?.allowedActions.includes('delete') && (
          <Button variant="danger" disabled={busy} onClick={() => setDeleting(true)}>
            Delete draft
          </Button>
        )
      }
    />
  );

  if (loadError || !choices) {
    return (
      <>
        {head}
        <Refusal message={loadError} />
        {!loadError && <p className="muted">Loading…</p>}
      </>
    );
  }
  if (saved && !saved.allowedActions.includes('edit')) {
    return (
      <>
        {head}
        <NotEditable receipt={saved} />
      </>
    );
  }

  /** The sentence of a field goes as soon as that field changes. */
  const edit = (change: (current: ReceiptDraft) => ReceiptDraft, fields: string[]) => {
    edits.current += 1;
    setDraft(change);
    setDirty(true);
    setError(null);
    setProblems((now) =>
      Object.fromEntries(Object.entries(now).filter(([field]) => !fields.includes(field))),
    );
  };
  const set = (key: HeadField, value: string) =>
    edit((current) => ({ ...current, [key]: value }), [key]);
  const setLine = (key: number, change: Partial<ReceiptLineDraft>) =>
    edit(
      (current) => ({
        ...current,
        lines: current.lines.map((line) => (line.key === key ? { ...line, ...change } : line)),
      }),
      Object.keys(change).map((field) => `${key}.${field}`),
    );

  const addLine = (part: PartListItem) => {
    // Below 0, so it never meets the id of a saved line.
    const key = -(edits.current + 1);
    edit((now) => ({ ...now, lines: [...now.lines, lineOfPart(part, key)] }), ['lines']);
    setAdding(false);
    focusNext.current = `[data-line="${key}"] input`;
  };
  const removeLine = (key: number) => {
    edit((now) => ({ ...now, lines: now.lines.filter((line) => line.key !== key) }), ['lines']);
    addButton.current?.focus();
  };

  const refuse = (found: Problems) => {
    setProblems(found);
    focusNext.current = '[aria-invalid="true"], [data-missing]';
  };

  /** One write at a time (C-34); a refusal shows its sentence and the form stays as typed. */
  const once = async (work: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    setProblems({});
    await work();
    sending.current = false;
    setBusy(false);
  };
  const take = (outcome: Outcome<GoodsReceiptSavedResponse>): GoodsReceiptSaved | null => {
    if (outcome.ok) return outcome.data.receipt;
    setError(outcome.message);
    return null;
  };

  /** Saves the draft, the first time as a new one; the answer is the saved draft or null. */
  const store = async (): Promise<GoodsReceiptSaved | null> => {
    const checked = draftRequest(draft);
    if (!checked.ok) {
      refuse(checked.problems);
      return null;
    }
    const sent = edits.current;
    const create = () => api.create(checked.data, keyFor(['create', checked.data]));
    const update = (one: GoodsReceiptSaved) => {
      const body = { ...checked.data, version: one.version };
      return api.update(one.id, body, keyFor(['update', one.id, body]));
    };
    const next = take(await (saved ? update(saved) : create()));
    if (!next) return null;
    setSaved(next);
    if (!saved) setAddress(`${LIST}/${next.id}/edit`);
    setSavedAt(formatTimeWib(new Date()).slice(0, TO_THE_MINUTE));
    // What was typed while it was saved is not saved yet.
    if (edits.current === sent) setDirty(false);
    return next;
  };

  const save = () =>
    once(async () => {
      await store();
    });

  const post = () =>
    once(async () => {
      // Checked as complete before the first request, so a forgotten field leaves no draft behind.
      const complete = postRequest(draft, saved?.version ?? 1);
      if (!complete.ok) return refuse(complete.problems);
      const stored = saved ?? (await store());
      if (!stored) return;
      const body = { ...complete.data, version: stored.version };
      const done = take(await api.post(stored.id, body, keyFor(['post', stored.id, body])));
      if (!done) return;
      setDirty(false);
      navigate(`${LIST}/${done.id}`);
    });

  const remove = ({ id: receiptId, version }: GoodsReceiptSaved) =>
    once(async () => {
      setDeleting(false);
      const key = keyFor(['delete', receiptId, version]);
      if (!take(await api.remove(receiptId, { version }, key))) return;
      setDirty(false);
      navigate(LIST);
    });

  const text = (key: HeadField, label: string) => (
    <CheckedField label={label} problem={problems[key]}>
      {(field) => (
        <input
          {...field}
          className="input"
          value={draft[key]}
          onChange={(event) => set(key, event.target.value)}
        />
      )}
    </CheckedField>
  );

  return (
    <div ref={form}>
      {head}
      <div className="grid g2 top vehicle-body">
        <section className="card white" aria-label="Receipt">
          <h2>
            <span className="circle-ic">
              <Icon name="spk" size={18} />
            </span>
            Receipt
          </h2>
          <div className="grid ge">
            <Field label="Number">
              {(field) => (
                <input
                  id={field}
                  className="input"
                  readOnly
                  value={saved?.number ?? 'Given at the first save'}
                />
              )}
            </Field>
            <CheckedField label="Date" problem={problems.receivedDate}>
              {(field) => (
                <input
                  {...field}
                  type="date"
                  className="input"
                  max={wibCalendarDay(new Date())}
                  value={draft.receivedDate}
                  onChange={(event) => set('receivedDate', event.target.value)}
                />
              )}
            </CheckedField>
            <CheckedField label="Supplier" problem={problems.vendorId}>
              {(field) => (
                <select
                  {...field}
                  className="input"
                  value={draft.vendorId}
                  onChange={(event) => set('vendorId', event.target.value)}
                >
                  <option value="">Choose a supplier</option>
                  {choices.vendors.map((vendor) => (
                    <option key={vendor.id} value={vendor.id}>
                      {vendor.label}
                    </option>
                  ))}
                </select>
              )}
            </CheckedField>
            {text('poNumber', 'PO number (optional)')}
            {text('invoiceNumber', 'Invoice or delivery note number')}
          </div>
        </section>
        <div>
          <section className="card white" aria-label="Summary">
            <h2>
              <span className="circle-ic">
                <Icon name="reports" size={18} />
              </span>
              Summary
            </h2>
            <dl className="facts">
              <div className="kv-row">
                <dt>Lines</dt>
                <dd>{draft.lines.length}</dd>
              </div>
              <div className="kv-row">
                <dt>Total</dt>
                <dd>{formatRupiah(totalOf(draft))}</dd>
              </div>
            </dl>
          </section>
          <div className="note vehicle-body" role="note">
            <Icon name="box" size={18} />
            <div>
              Posting raises stock and average cost at once, without approval. A posted receipt
              cannot be edited: use GR correction.
            </div>
          </div>
        </div>
      </div>

      <section className="card white vehicle-body" aria-label="Items">
        <h2>
          <span className="circle-ic">
            <Icon name="box" size={18} />
          </span>
          Items
        </h2>
        {draft.lines.length > 0 && (
          <div className="table-wrap">
            <table className="table receipt-lines">
              <thead>
                <tr>
                  <th>Part</th>
                  <th className="num">Qty</th>
                  <th className="num">Unit price</th>
                  <th>Expiry</th>
                  <th>Rack</th>
                  <th className="num">Total</th>
                  <th>
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {draft.lines.map((line) => (
                  <Line
                    key={line.key}
                    line={line}
                    problems={problems}
                    onChange={(change) => setLine(line.key, change)}
                    onRemove={() => removeLine(line.key)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {problems.lines && <p className="field-problem">{problems.lines}</p>}
        {adding && (
          <PartSearch
            parts={choices.parts}
            onPick={addLine}
            onClose={() => {
              setAdding(false);
              addButton.current?.focus();
            }}
          />
        )}
        <div className="bar bar-start">
          <Button
            ref={addButton}
            data-missing={problems.lines ? '' : undefined}
            onClick={() => setAdding(true)}
          >
            <Icon name="plus" size={16} />
            Add item
          </Button>
        </div>
        <p className="small muted">
          A changed rack becomes the rack of the part when the receipt is posted.
        </p>
      </section>

      <div className="bar">
        <Refusal message={error} />
        <span className="grow" />
        <span className="small muted" role="status">
          {savedAt && `Saved at ${savedAt}`}
        </span>
        <Button disabled={busy} onClick={() => guard.leave(() => navigate(LIST))}>
          Cancel
        </Button>
        <Button disabled={busy} onClick={() => void save()}>
          Save draft
        </Button>
        {(!saved || saved.allowedActions.includes('post')) && (
          <Button variant="primary" disabled={busy} onClick={() => void post()}>
            Post receipt
          </Button>
        )}
      </div>

      {deleting && saved && (
        <ConfirmDialog
          title="Delete this draft?"
          body={`${saved.number} leaves the list and its number is not used again.`}
          confirmLabel="Delete draft"
          cancelLabel="Keep it"
          onCancel={() => setDeleting(false)}
          onConfirm={() => void remove(saved)}
        />
      )}
      {guard.dialog}
    </div>
  );
}

/** AC-INV-002: a posted receipt is never edited; it offers GR correction instead. */
function NotEditable({ receipt }: { receipt: GoodsReceiptSaved }) {
  if (receipt.status === 'Draft') {
    return <Refusal message="This Goods Receipt cannot be edited." />;
  }
  return (
    <div className="note bad" role="note">
      <Icon name="lock" size={18} />
      <div>
        {`${receipt.number} is posted and cannot be edited. Correct it with a GR correction.`}
        {receipt.allowedActions.includes('correct') && (
          <div className="note-action">
            <a className="btn btn-secondary" href={`${LIST}/${receipt.id}/correct`}>
              GR correction
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

function Line({
  line,
  problems,
  onChange,
  onRemove,
}: {
  line: ReceiptLineDraft;
  problems: Problems;
  onChange: (change: Partial<ReceiptLineDraft>) => void;
  onRemove: () => void;
}) {
  const cell = (key: 'quantity' | 'unitPrice' | 'expiryDate' | 'rack', label: string) => ({
    label: `${label} of ${line.sku}`,
    problem: problems[`${line.key}.${key}`],
    value: line[key] ?? '',
    onValue: (value: string) => onChange({ [key]: value }),
  });
  return (
    <tr data-line={line.key}>
      <td className="wrap">
        {line.partName}
        <div className="small muted">{line.sku}</div>
      </td>
      <td className="num">
        <CellInput {...cell('quantity', 'Quantity')} inputMode="decimal" />
      </td>
      <td className="num">
        <CellInput {...cell('unitPrice', 'Unit price')} inputMode="decimal" />
      </td>
      <td>
        <CellInput {...cell('expiryDate', 'Expiry date')} type="date" />
      </td>
      <td>
        <CellInput {...cell('rack', 'Rack')} value={line.rack ?? line.partRack ?? ''} />
      </td>
      <td className="num">{formatRupiah(totalOfLine(line))}</td>
      <td>
        <Button aria-label={`Remove ${line.sku}`} onClick={onRemove}>
          Remove
        </Button>
      </td>
    </tr>
  );
}
