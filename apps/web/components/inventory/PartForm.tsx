'use client';

import {
  PART_UNITS,
  parseDecimal,
  PartRequestSchema,
  PartUpdateRequestSchema,
  typedQuantity,
  unitLabel,
  type Part,
  type PartDetailResponse,
} from '@bmi/shared';
import { useEffect, useRef, useState } from 'react';
import type { PartsApi } from '../../lib/parts-api';
import { Button } from '../kit/Button';
import { ConfirmDialog } from '../kit/ConfirmDialog';
import { Icon } from '../kit/Icon';
import { Field, Refusal } from '../kit/SidePanel';
import { useLeaveGuard } from '../kit/useLeaveGuard';
import { PageHead } from '../shell/AppShell';

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** The form's working copy; everything stays as typed until Save checks it. */
interface Draft {
  sku: string;
  name: string;
  category: string;
  /** The text of New category…, or null while a known one is chosen. */
  newCategory: string | null;
  unit: string;
  brand: string;
  reorderPoint: string;
  rack: string;
  reason: string;
}

const BLANK: Draft = {
  sku: '',
  name: '',
  category: '',
  newCategory: null,
  unit: 'pcs',
  brand: '',
  reorderPoint: '',
  rack: '',
  reason: '',
};

/** A quantity in a field: the plain number with a decimal comma, 12500 or 2,5 (specs/design.md 5.39). */
const plain = (quantity: string) => parseDecimal(quantity).toFixed().replace('.', ',');

const draftOf = (part: Part): Draft => ({
  sku: part.sku,
  name: part.name,
  category: part.category ?? '',
  newCategory: null,
  unit: part.unit,
  brand: part.brand ?? '',
  reorderPoint: plain(part.reorderPoint),
  rack: part.rack ?? '',
  reason: '',
});

/** The value of the option New category…; a category is trimmed, so none can be a space. */
const NEW_CATEGORY = ' ';

type Mode = { kind: 'add' } | { kind: 'edit'; id: number };

/**
 * REQ-INV-002 AddPart and PartEdit, with REQ-INV-003 PartDeactivate. DEC-178 (1): the part item type
 * comes with TASK-501. Quantity and average cost are never edited here (BR-06).
 */
export function PartForm({
  api,
  mode,
  navigate,
}: {
  api: PartsApi;
  mode: Mode;
  navigate: (path: string) => void;
}) {
  const [categories, setCategories] = useState<string[] | null>(null);
  const [page, setPage] = useState<PartDetailResponse | null>(null);
  const [draft, setDraft] = useState<Draft>(BLANK);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const guard = useLeaveGuard();
  const { setDirty } = guard;
  const editId = mode.kind === 'edit' ? mode.id : null;

  // NFR-01: the same click again sends the same key; a changed request is a new one.
  const attempt = useRef<{ what: string; key: string } | null>(null);
  const keyFor = (what: unknown) => {
    const text = JSON.stringify(what);
    if (attempt.current?.what !== text) attempt.current = { what: text, key: newKey() };
    return attempt.current.key;
  };

  useEffect(() => {
    void (async () => {
      if (editId === null) {
        const list = await api.list();
        if (list.ok) setCategories(list.data.categories);
        else setLoadError(list.message);
        return;
      }
      const one = await api.get(editId);
      if (!one.ok) return setLoadError(one.message);
      setPage(one.data);
      setDraft(draftOf(one.data.part));
      setCategories(one.data.categories);
    })();
  }, [api, editId]);

  const part = page?.part ?? null;
  const head = (
    <PageHead
      crumb={editId === null ? 'Inventory / New' : `Inventory / ${part?.sku ?? ''}`}
      title={editId === null ? 'Add part' : 'Edit part'}
      actions={
        part?.allowedActions.includes('deactivate') && (
          <Button
            variant="danger"
            disabled={busy}
            onClick={() =>
              // The dialog ends on PartDetail, so what was typed is asked for first (C-12).
              guard.leave(() => {
                setDraft(draftOf(part));
                setError(null);
                setDeactivating(true);
              })
            }
          >
            Deactivate part
          </Button>
        )
      }
    />
  );

  if (loadError) {
    return (
      <>
        {head}
        <Refusal message={loadError} />
      </>
    );
  }
  if (!categories) return head;
  if (part && !part.allowedActions.includes('edit')) {
    return (
      <>
        {head}
        <Refusal message="This part cannot be edited." />
      </>
    );
  }

  const locked = page?.lock != null;

  const edit = (change: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...change }));
    setDirty(true);
    setError(null);
  };

  /** One write at a time; a refusal shows its sentence and keeps the form (C-34, NFR-03). */
  const run = async (
    write: () => Promise<{ ok: true; data: { part: Part } } | { ok: false; message: string }>,
    then: (saved: Part) => void,
  ) => {
    setBusy(true);
    const outcome = await write();
    setBusy(false);
    if (!outcome.ok) return setError(outcome.message);
    setError(null);
    return then(outcome.data.part);
  };

  const open = (saved: Part) => {
    setDirty(false);
    navigate(`/inventory/${saved.id}`);
  };

  const save = async () => {
    const fields = {
      sku: draft.sku,
      name: draft.name,
      category: draft.newCategory ?? draft.category,
      unit: draft.unit,
      brand: draft.brand,
      reorderPoint: typedQuantity(draft.reorderPoint),
      rack: draft.rack,
    };
    if (part) {
      const parsed = PartUpdateRequestSchema.safeParse({
        ...fields,
        reason: draft.reason,
        version: part.version,
      });
      if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the form.');
      return run(
        () => api.update(part.id, parsed.data, keyFor(['update', part.id, parsed.data])),
        open,
      );
    }
    const parsed = PartRequestSchema.safeParse(fields);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the form.');
    return run(() => api.create(parsed.data, keyFor(['create', parsed.data])), open);
  };

  /** Stays on the page: the form keeps what was typed and takes the new version. */
  const activate = async (current: PartDetailResponse) => {
    const { id, version } = current.part;
    await run(
      () => api.activate(id, { version }, keyFor(['activate', id, version])),
      (saved) => setPage({ ...current, part: saved }),
    );
  };

  const deactivate = async ({ id, version }: Part) => {
    setDeactivating(false);
    await run(() => api.deactivate(id, { version }, keyFor(['deactivate', id, version])), open);
  };

  const text = (key: 'name' | 'brand' | 'rack', label: string) => (
    <Field label={label}>
      {(id) => (
        <input
          id={id}
          className="input"
          value={draft[key]}
          onChange={(e) => edit({ [key]: e.target.value })}
        />
      )}
    </Field>
  );

  return (
    <>
      {head}
      {page && !page.part.isActive && (
        <div className="note vehicle-body" role="note">
          <Icon name="lock" size={18} />
          <div>
            This part is Inactive: it is not offered in new documents, its history stays readable.
            {page.part.allowedActions.includes('activate') && (
              <div className="note-action">
                <Button disabled={busy} onClick={() => void activate(page)}>
                  Activate part
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
      {page && (
        <div className="note vehicle-body" role="note">
          <Icon name="lock" size={18} />
          <div>
            {page.lock && `${page.lock} `}
            Quantity and average cost are never edited here.
            {page.part.isActive &&
              page.deactivateBlock &&
              ` This part cannot be deactivated yet: ${page.deactivateBlock}`}
          </div>
        </div>
      )}
      <section className="card white vehicle-body">
        <h2>
          <span className="circle-ic">
            <Icon name="box" size={18} />
          </span>
          Part
        </h2>
        <div className="grid ge">
          <Field label="SKU">
            {(id) => (
              <input
                id={id}
                className="input"
                value={draft.sku}
                readOnly={locked}
                onChange={(e) => edit({ sku: e.target.value })}
              />
            )}
          </Field>
          {text('name', 'Name')}
          <div>
            <Field label="Category">
              {(id) => (
                <select
                  id={id}
                  className="input"
                  value={draft.newCategory === null ? draft.category : NEW_CATEGORY}
                  onChange={(e) =>
                    edit(
                      e.target.value === NEW_CATEGORY
                        ? { newCategory: '' }
                        : { category: e.target.value, newCategory: null },
                    )
                  }
                >
                  {draft.category === '' && <option value="">Choose a category</option>}
                  {categories.map((category) => (
                    <option key={category}>{category}</option>
                  ))}
                  <option value={NEW_CATEGORY}>New category…</option>
                </select>
              )}
            </Field>
            {draft.newCategory !== null && (
              <Field label="New category">
                {(id) => (
                  <input
                    id={id}
                    className="input"
                    value={draft.newCategory ?? ''}
                    onChange={(e) => edit({ newCategory: e.target.value })}
                  />
                )}
              </Field>
            )}
          </div>
          <Field label="Unit">
            {(id) => (
              <select
                id={id}
                className="input"
                value={draft.unit}
                disabled={locked}
                onChange={(e) => edit({ unit: e.target.value })}
              >
                {PART_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {unitLabel(unit)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {text('brand', 'Brand')}
          <Field label="Reorder point">
            {(id) => (
              <input
                id={id}
                className="input"
                inputMode="decimal"
                value={draft.reorderPoint}
                onChange={(e) => edit({ reorderPoint: e.target.value })}
              />
            )}
          </Field>
          {text('rack', 'Rack')}
        </div>
      </section>

      <div className="bar">
        {part && (
          <div className="reason">
            <Field label="Reason for the change">
              {(id) => (
                <input
                  id={id}
                  className="input"
                  value={draft.reason}
                  onChange={(e) => edit({ reason: e.target.value })}
                />
              )}
            </Field>
          </div>
        )}
        <Refusal message={error} />
        <span className="grow" />
        <Button
          disabled={busy}
          onClick={() =>
            guard.leave(() => navigate(editId === null ? '/inventory' : `/inventory/${editId}`))
          }
        >
          Cancel
        </Button>
        <Button variant="primary" disabled={busy} onClick={() => void save()}>
          {part ? 'Save changes' : 'Save part'}
        </Button>
      </div>

      {deactivating && part && (
        <ConfirmDialog
          title={`Deactivate ${part.name}?`}
          body="Stops new use; history stays."
          confirmLabel="Deactivate part"
          cancelLabel="Keep"
          onCancel={() => setDeactivating(false)}
          onConfirm={() => void deactivate(part)}
        />
      )}
      {guard.dialog}
    </>
  );
}
