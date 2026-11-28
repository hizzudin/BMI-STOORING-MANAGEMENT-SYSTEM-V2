'use client';

import type { AssignmentModule, AssignmentModuleListResponse, ModuleStatus } from '@bmi/shared';
import { useCallback, useEffect, useId, useRef, useState, type DragEvent } from 'react';
import type { RegistryApi } from '../../lib/registry-api';
import { Button } from '../kit/Button';
import { ConfirmDialog } from '../kit/ConfirmDialog';
import { Field, Refusal } from '../kit/SidePanel';
import { StatusPill, type Tone } from '../kit/StatusPill';
import { useLeaveGuard } from '../kit/useLeaveGuard';
import { PageHead } from '../shell/AppShell';

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** DEC-150: the three statuses and their pills (SettingsModules artboard). */
const STATUS: Record<ModuleStatus, { label: string; tone: Tone }> = {
  Active: { label: 'Active', tone: 'success' },
  Inactive: { label: 'Inactive', tone: 'neutral' },
  Not_in_code: { label: 'Not in code', tone: 'warning' },
};

const words = (text: string) => text.replaceAll('_', ' ');
const codesOf = (page: AssignmentModuleListResponse) => page.items.map((m) => m.code);
const sameOrder = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((code, index) => code === b[index]);

type Confirm =
  | { kind: 'none' }
  | { kind: 'discard'; go: () => void }
  | { kind: 'deactivate' }
  | { kind: 'activate' };

/** DeactivateModule and ActivateModule: a required reason (REQ-REG-005, DEC-150). */
function ReasonDialog({
  title,
  note,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: string;
  note: string;
  confirmLabel: string;
  danger: boolean;
  onConfirm: (reason: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const titleId = useId();
  const reasonId = useId();
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => reasonRef.current?.focus(), []);

  const confirm = async () => {
    setBusy(true);
    const refusal = await onConfirm(reason.trim());
    setBusy(false);
    if (refusal) setError(refusal);
  };

  return (
    <div className="overlay" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(event) => event.key === 'Escape' && onClose()}
      >
        <h3 id={titleId}>{title}</h3>
        <p className="muted">{note}</p>
        <div className="field">
          <label htmlFor={reasonId}>Reason</label>
          <textarea
            id={reasonId}
            ref={reasonRef}
            className="input"
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setError(null);
            }}
          />
        </div>
        <Refusal message={error} />
        <div className="bar">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            disabled={busy || reason.trim() === ''}
            onClick={() => void confirm()}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * SettingsModules (REQ-REG-008, REQ-REG-005, DEC-150, DEC-151): every module in Create SPK palette
 * order; a holder of registry.manage renames one, reorders the palette (drag, or Move up and Move
 * down, then Save order) and deactivates or activates one with a reason. Every button comes from
 * allowedActions, never from the role.
 */
export function Modules({ api }: { api: RegistryApi }) {
  const [page, setPage] = useState<AssignmentModuleListResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [nameDirty, setNameDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [orderSaved, setOrderSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>({ kind: 'none' });
  const dragged = useRef<string | null>(null);
  const guard = useLeaveGuard();
  const { setDirty: setGuardDirty } = guard;

  /** The saved list; a reload drops an unsaved order (after a 409, DEC-151). */
  const load = useCallback(async () => {
    const outcome = await api.list();
    if (!outcome.ok) return setLoadError(outcome.message);
    setPage(outcome.data);
    setOrder(codesOf(outcome.data));
    setSelected((current) =>
      outcome.data.items.some((m) => m.code === current)
        ? current
        : (outcome.data.items[0]?.code ?? null),
    );
    return undefined;
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const items = page?.items ?? [];
  const byCode = new Map(items.map((m) => [m.code, m]));
  const current = selected ? byCode.get(selected) : undefined;
  const orderDirty = page !== null && !sameOrder(order, codesOf(page));

  // The panel shows the saved name of the module it opens.
  const currentName = current?.name;
  useEffect(() => {
    if (currentName === undefined) return;
    setName(currentName);
    setNameDirty(false);
  }, [selected, currentName]);

  useEffect(() => setGuardDirty(nameDirty || orderDirty), [nameDirty, orderDirty, setGuardDirty]);

  const head = (
    <PageHead
      crumb="Settings"
      title="Modules"
      actions={
        <a className="btn btn-secondary" href="/settings">
          Back to Settings
        </a>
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
  if (!page) return head;

  const pageActions = new Set(page.allowedActions);
  const canReorder = pageActions.has('reorder');
  const canOpenSpk = pageActions.has('openSpk');
  const allowed = new Set(current?.allowedActions ?? []);
  const index = selected ? order.indexOf(selected) : -1;

  /** Every answer carries the module's new version: keep it in the saved list (DEC-151). */
  const replace = (module: AssignmentModule) =>
    setPage((now) =>
      now ? { ...now, items: now.items.map((m) => (m.code === module.code ? module : m)) } : now,
    );

  const refuse = async (status: number, message: string, show: (text: string) => void) => {
    show(message);
    // 409 stale, 403 a state another user changed (DEC-151): the page catches up.
    if (status === 409 || status === 403) await load();
  };

  /** C-16: an unsaved name is dropped only after a confirmation. */
  const leave = (go: () => void) => (nameDirty ? setConfirm({ kind: 'discard', go }) : go());
  const choose = (code: string) =>
    leave(() => {
      setSelected(code);
      setError(null);
      setSaved(false);
    });

  const reordered = (next: string[]) => {
    setOrder(next);
    setOrderSaved(false);
    setOrderError(null);
  };

  const move = (from: number, to: number) => {
    if (from < 0 || to < 0 || from >= order.length || to >= order.length) return;
    const next = [...order];
    const [code] = next.splice(from, 1);
    next.splice(to, 0, code as string);
    reordered(next);
  };

  /** The dragged row goes before the row it is dropped on; a drop on itself changes nothing. */
  const dropOn = (target: string) => {
    const from = dragged.current;
    dragged.current = null;
    if (!from || from === target) return;
    const next = order.filter((code) => code !== from);
    next.splice(next.indexOf(target), 0, from);
    reordered(next);
  };

  /** C-17: the name, trimmed, with the version it was read at. */
  const save = async () => {
    if (!current) return;
    setSaved(false);
    setBusy(true);
    const outcome = await api.rename(
      current.code,
      { name: name.trim(), version: current.version },
      newKey(),
    );
    setBusy(false);
    if (!outcome.ok) return refuse(outcome.status, outcome.message, setError);
    replace(outcome.data);
    setName(outcome.data.name);
    setNameDirty(false);
    setSaved(true);
    return undefined;
  };

  /** DEC-150: the whole order, every module once with its version. */
  const saveOrder = async () => {
    setBusy(true);
    const outcome = await api.reorder(
      { items: order.map((code) => ({ code, version: byCode.get(code)?.version ?? 1 })) },
      newKey(),
    );
    setBusy(false);
    if (!outcome.ok) return refuse(outcome.status, outcome.message, setOrderError);
    setPage(outcome.data);
    setOrder(codesOf(outcome.data));
    setOrderSaved(true);
    return undefined;
  };

  const setActive = async (active: boolean, reason: string): Promise<string | null> => {
    if (!current) return null;
    const outcome = active
      ? await api.activate(current.code, { reason }, newKey())
      : await api.deactivate(current.code, { reason }, newKey());
    if (!outcome.ok) {
      if (outcome.status === 409 || outcome.status === 403) await load();
      return outcome.message;
    }
    replace(outcome.data);
    setConfirm({ kind: 'none' });
    return null;
  };

  const dragProps = (code: string) =>
    canReorder
      ? {
          draggable: true,
          onDragStart: (event: DragEvent<HTMLTableRowElement>) => {
            dragged.current = code;
            event.dataTransfer?.setData('text/plain', code);
          },
          onDragOver: (event: DragEvent<HTMLTableRowElement>) => event.preventDefault(),
          onDrop: (event: DragEvent<HTMLTableRowElement>) => {
            event.preventDefault();
            dropOn(code);
          },
        }
      : {};

  return (
    <>
      {head}
      <div className="master-detail">
        <div>
          {canReorder && (
            <div className="order-bar">
              <span className="small grow">
                {orderDirty ? (
                  <>
                    <b>Palette order changed.</b> <span className="muted">Not saved yet.</span>
                  </>
                ) : orderSaved ? (
                  <span role="status">Saved.</span>
                ) : (
                  <span className="muted">
                    Drag a row, or use Move up and Move down, to change the order of the Create SPK
                    palette.
                  </span>
                )}
              </span>
              <Button disabled={busy || index <= 0} onClick={() => move(index, index - 1)}>
                Move up
              </Button>
              <Button
                disabled={busy || index < 0 || index >= order.length - 1}
                onClick={() => move(index, index + 1)}
              >
                Move down
              </Button>
              <Button
                variant="primary"
                disabled={busy || !orderDirty}
                onClick={() => void saveOrder()}
              >
                Save order
              </Button>
            </div>
          )}
          <Refusal message={orderError} />
          <div className="table-wrap">
            <table className="table modules-table">
              <thead>
                <tr>
                  <th aria-label="Drag" />
                  <th>#</th>
                  <th>Module</th>
                  <th>Executor roles</th>
                  <th>Cost kind</th>
                  <th>Status</th>
                  <th className="num">Open SPKs</th>
                </tr>
              </thead>
              <tbody>
                {order.map((code, position) => {
                  const m = byCode.get(code);
                  if (!m) return null;
                  const status = STATUS[m.status];
                  return (
                    <tr
                      key={code}
                      aria-selected={code === selected}
                      className={code === selected ? 'sel' : undefined}
                      tabIndex={0}
                      onClick={() => choose(code)}
                      onKeyDown={(event) => {
                        // REQ-REG-001: a row is selected by keyboard too, for Move up and Move down.
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        choose(code);
                      }}
                      {...dragProps(code)}
                    >
                      <td className="grip" aria-hidden="true">
                        {canReorder ? '⋮⋮' : ''}
                      </td>
                      <td className="pos">{position + 1}</td>
                      <td>
                        <b>{m.name}</b>
                        <div className="small muted">{m.code}</div>
                      </td>
                      <td>{m.executorRoles.map(words).join(', ')}</td>
                      <td>{m.costKind}</td>
                      <td>
                        <StatusPill tone={status.tone}>{status.label}</StatusPill>
                      </td>
                      <td className="num">{m.openSpkCount}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        {current && (
          <section className="panel" aria-label="Module">
            {current.status === 'Not_in_code' && (
              <div className="note warn">
                This module has no code yet; it is not offered in Create SPK.
              </div>
            )}
            <Field label="Code">
              {(id) => (
                <>
                  <input id={id} className="input" value={current.code} readOnly />
                  <div className="small muted">Set by the module&apos;s own migration</div>
                </>
              )}
            </Field>
            <Field label="Name">
              {(id) => (
                <>
                  <input
                    id={id}
                    className="input"
                    maxLength={100}
                    value={name}
                    readOnly={!allowed.has('rename')}
                    onChange={(event) => {
                      setName(event.target.value);
                      setNameDirty(true);
                      setError(null);
                      setSaved(false);
                    }}
                  />
                  <div className="small muted">
                    Shown in the Create SPK palette, the SPK and its document
                  </div>
                </>
              )}
            </Field>
            <div className="field-pair">
              <div className="field">
                <span className="label">Executor roles</span>
                <div>{current.executorRoles.map(words).join(', ')}</div>
              </div>
              <div className="field">
                <span className="label">Cost kind</span>
                <div>{current.costKind}</div>
              </div>
            </div>
            <div className="field">
              <span className="label">Tracks work time</span>
              <div>{current.tracksWorkTime ? 'Yes' : 'No'}</div>
            </div>
            <div className="field">
              <span className="label">Open SPKs that use it</span>
              <div>
                <b>{current.openSpkCount}</b>{' '}
                <span className="muted">not Completed or Cancelled</span>
              </div>
              {current.openSpks.length > 0 && (
                <div className="spk-links">
                  {current.openSpks.map((spk) =>
                    canOpenSpk ? (
                      <a key={spk.id} href={`/spk/${spk.id}`}>
                        {spk.spkNumber}
                      </a>
                    ) : (
                      <span key={spk.id}>{spk.spkNumber}</span>
                    ),
                  )}
                </div>
              )}
            </div>
            <Refusal message={error} />
            {saved && (
              <p className="small muted" role="status">
                Saved.
              </p>
            )}
            <div className="bar">
              {allowed.has('deactivate') && (
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() => setConfirm({ kind: 'deactivate' })}
                >
                  Deactivate
                </Button>
              )}
              {allowed.has('activate') && (
                <Button disabled={busy} onClick={() => setConfirm({ kind: 'activate' })}>
                  Activate
                </Button>
              )}
              {allowed.has('rename') && (
                <>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      leave(() => {
                        setName(current.name);
                        setNameDirty(false);
                        setError(null);
                      })
                    }
                  >
                    Discard changes
                  </Button>
                  <Button
                    variant="primary"
                    disabled={busy}
                    aria-busy={busy}
                    onClick={() => void save()}
                  >
                    Save
                  </Button>
                </>
              )}
            </div>
          </section>
        )}
      </div>

      {confirm.kind === 'discard' && (
        <ConfirmDialog
          title="Discard your changes?"
          body="The module name goes back to what was saved."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          onCancel={() => setConfirm({ kind: 'none' })}
          onConfirm={() => {
            const { go } = confirm;
            setNameDirty(false);
            setConfirm({ kind: 'none' });
            go();
          }}
        />
      )}
      {confirm.kind === 'deactivate' && current && (
        <ReasonDialog
          title={`Deactivate ${current.name}?`}
          note={`No new step can use this module. ${current.openSpkCount} open SPK${
            current.openSpkCount === 1 ? '' : 's'
          } keep their ${current.name} steps, and every SPK stays readable.`}
          confirmLabel="Deactivate"
          danger
          onConfirm={(reason) => setActive(false, reason)}
          onClose={() => setConfirm({ kind: 'none' })}
        />
      )}
      {confirm.kind === 'activate' && current && (
        <ReasonDialog
          title={`Activate ${current.name}?`}
          note="New steps can use this module again."
          confirmLabel="Activate"
          danger={false}
          onConfirm={(reason) => setActive(true, reason)}
          onClose={() => setConfirm({ kind: 'none' })}
        />
      )}
      {guard.dialog}
    </>
  );
}
