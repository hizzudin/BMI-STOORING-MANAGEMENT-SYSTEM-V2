'use client';

import {
  formatNumber,
  type PmPackage,
  type PmPackageListResponse,
  type PmPackageRequest,
  type PmPackageUpdateRequest,
} from '@bmi/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PmPackagesApi } from '../../lib/pm-packages-api';
import { Button } from '../kit/Button';
import { ConfirmDialog } from '../kit/ConfirmDialog';
import { Icon } from '../kit/Icon';
import { Refusal } from '../kit/SidePanel';
import { StatusPill } from '../kit/StatusPill';
import { PageHead } from '../shell/AppShell';
import { PmPackageForm, type PmField, type SaveRefusal } from './PmPackageForm';

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const intervalText = (pkg: PmPackage) =>
  pkg.intervalKm === null
    ? `${formatNumber(pkg.intervalDays)} days`
    : `${formatNumber(pkg.intervalKm)} km or ${formatNumber(pkg.intervalDays)} days`;

const presetText = (pkg: PmPackage) =>
  pkg.preset
    ? `${pkg.preset.name} v${pkg.preset.version}${pkg.preset.active ? '' : ' (inactive)'}`
    : 'None';

/** DEC-165 S7: a server 400 names its field, so the sentence sits under the control. */
const fieldOfMessage = (message: string): PmField | undefined => {
  if (message.includes('code')) return 'code';
  if (message.includes('preset')) return 'preset';
  if (message.includes('vehicle class')) return 'class';
  if (message.includes('Towed class') || message.includes('interval in km')) return 'km';
  if (message.includes('interval in days')) return 'days';
  return undefined;
};

/**
 * SettingsPMPackages (TASK-209, REQ-REG-007, DEC-70, DEC-164, DEC-165): packages per vehicle class,
 * a class filter, a detail panel and the package dialog. Every control comes from allowedActions
 * (DEC-93); a package is deactivated, never deleted (BR-10).
 */
export function PmPackages({ api }: { api: PmPackagesApi }) {
  const [page, setPage] = useState<PmPackageListResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [editing, setEditing] = useState<PmPackage | 'new' | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState('');
  const editRef = useRef<HTMLButtonElement>(null);
  const newRef = useRef<HTMLButtonElement>(null);
  const attempt = useRef<{ what: string; key: string } | null>(null);
  const keyFor = (what: string) => {
    if (attempt.current?.what !== what) attempt.current = { what, key: newKey() };
    return attempt.current.key;
  };

  const load = useCallback(
    async (select?: number): Promise<PmPackageListResponse | null> => {
      const outcome = await api.list();
      if (!outcome.ok) {
        setLoadError(outcome.message);
        return null;
      }
      setPage(outcome.data);
      setSelected((current) => {
        const wanted = select ?? current;
        const packages = outcome.data.packages;
        return packages.some((one) => one.id === wanted)
          ? (wanted ?? null)
          : (packages[0]?.id ?? null);
      });
      return outcome.data;
    },
    [api],
  );

  useEffect(() => {
    void load();
  }, [api, load]);

  const head = (
    <PageHead
      crumb="Settings"
      title="PM packages"
      actions={
        <>
          <a className="btn btn-secondary" href="/settings">
            Back to Settings
          </a>
          {page?.allowedActions.includes('create') && (
            <Button
              ref={newRef}
              variant="primary"
              onClick={() => {
                setError(null);
                setEditing('new');
              }}
            >
              <Icon name="plus" size={16} />
              New package
            </Button>
          )}
        </>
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

  const needle = search.trim().toLowerCase();
  const shown = page.packages.filter(
    (one) =>
      (needle === '' ||
        one.code.toLowerCase().includes(needle) ||
        one.name.toLowerCase().includes(needle)) &&
      (classFilter === '' || String(one.vehicleClassId) === classFilter),
  );
  const current = page.packages.find((one) => one.id === selected) ?? null;
  const choose = (id: number) => {
    setSelected(id);
    setError(null);
  };

  const save = async (
    body: PmPackageRequest | PmPackageUpdateRequest,
    isNew: boolean,
  ): Promise<SaveRefusal | null> => {
    const target = editing === 'new' || editing === null ? null : editing;
    const what = isNew ? 'new' : `edit:${target?.id ?? 0}`;
    const key = keyFor(JSON.stringify([what, body]));
    const outcome = isNew
      ? await api.create(body as PmPackageRequest, key)
      : await api.update((target as PmPackage).id, body as PmPackageUpdateRequest, key);
    if (!outcome.ok) {
      if (outcome.status === 409 && outcome.message.includes('code')) {
        return { message: outcome.message, field: 'code' };
      }
      if (outcome.status === 409 && outcome.message.includes('preset')) {
        await load(target?.id);
        return { message: outcome.message, field: 'preset' };
      }
      // NFR-03: a stale page is reloaded and the dialog resets to the saved record.
      if (outcome.status === 409) {
        const fresh = await load(target?.id);
        const updated = fresh?.packages.find((one) => one.id === target?.id);
        if (updated) setEditing(updated);
        return { message: outcome.message };
      }
      return { message: outcome.message, field: fieldOfMessage(outcome.message) };
    }
    attempt.current = null;
    const stored = (outcome.data as { pmPackage: PmPackage }).pmPackage;
    setEditing(null);
    await load(stored.id);
    setSaved('Package saved.');
    requestAnimationFrame(() => (editRef.current ?? newRef.current)?.focus());
    return null;
  };

  const deactivate = async () => {
    setDeactivating(false);
    if (!current) return;
    const outcome = await api.deactivate(
      current.id,
      { version: current.version },
      keyFor(`deactivate:${current.id}`),
    );
    if (!outcome.ok) {
      setError(outcome.message);
      if (outcome.status === 409) await load(current.id);
      return;
    }
    attempt.current = null;
    await load(current.id);
  };

  const activate = async () => {
    if (!current) return;
    const outcome = await api.activate(
      current.id,
      { version: current.version },
      keyFor(`activate:${current.id}`),
    );
    if (!outcome.ok) {
      setError(outcome.message);
      if (outcome.status === 409) await load(current.id);
      return;
    }
    attempt.current = null;
    await load(current.id);
  };

  return (
    <>
      {head}
      <p className="sr-only" role="status" aria-live="polite">
        {saved}
      </p>
      <div className="master-detail">
        <div>
          <div className="preset-filters">
            <input
              type="search"
              className="input search"
              aria-label="Search packages"
              placeholder="Search packages"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <select
              className="input auto"
              aria-label="Vehicle class"
              value={classFilter}
              onChange={(event) => setClassFilter(event.target.value)}
            >
              <option value="">All classes</option>
              {page.classes.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Package</th>
                  <th>Class</th>
                  <th>Interval</th>
                  <th>SPK preset</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((one) => (
                  <tr
                    key={one.id}
                    aria-selected={one.id === selected}
                    className={one.id === selected ? 'sel' : undefined}
                    tabIndex={0}
                    onClick={() => choose(one.id)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' && event.key !== ' ') return;
                      event.preventDefault();
                      choose(one.id);
                    }}
                  >
                    <td>
                      <b>{one.name}</b>
                      <div className="small muted">{one.code}</div>
                    </td>
                    <td>{one.vehicleClassName}</td>
                    <td>{intervalText(one)}</td>
                    <td>{presetText(one)}</td>
                    <td>
                      <StatusPill tone={one.isActive ? 'success' : 'neutral'}>
                        {one.status}
                      </StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown.length === 0 && (
              <p className="small muted">
                {page.packages.length === 0
                  ? 'No PM packages yet. Create the first package for a vehicle class.'
                  : 'No package matches.'}
              </p>
            )}
          </div>
        </div>
        {current && (
          <section className="panel" aria-label="PM package">
            <h2 className="preset-title">
              {current.name} <StatusPill tone="info">{current.code}</StatusPill>
              <StatusPill tone={current.isActive ? 'success' : 'neutral'}>
                {current.status}
              </StatusPill>
            </h2>
            {!current.isActive && (
              <div className="note">
                <Icon name="lock" size={18} />
                <div>
                  Not offered for new alerts or schedules. Existing schedules, alerts and SPKs keep
                  it.
                </div>
              </div>
            )}
            <dl className="preset-facts pm-facts">
              <div>
                <dt>Code</dt>
                <dd>{current.code}</dd>
              </div>
              <div>
                <dt>Vehicle class</dt>
                <dd>{current.vehicleClassName}</dd>
              </div>
              <div>
                <dt>Interval in km</dt>
                <dd>
                  {current.intervalKm === null ? '-' : `${formatNumber(current.intervalKm)} km`}
                </dd>
              </div>
              <div>
                <dt>Interval in days</dt>
                <dd>{formatNumber(current.intervalDays)} days</dd>
              </div>
            </dl>
            <div className="field">
              <span className="label">SPK preset</span>
              <div>{presetText(current)}</div>
              <div className="small muted">
                Follows the newest version of this preset; None is allowed
              </div>
            </div>
            <span className="label" id="pm-tasks-label">
              Tasks
            </span>
            <ol className="pm-task-list" aria-labelledby="pm-tasks-label">
              {current.tasks.map((task, index) => (
                <li key={task.id}>
                  <span className="num">{index + 1}</span>
                  <div className="grow">{task.description}</div>
                </li>
              ))}
            </ol>
            <Refusal message={error} />
            <div className="bar">
              {current.allowedActions.includes('deactivate') && (
                <Button variant="danger" onClick={() => setDeactivating(true)}>
                  Deactivate
                </Button>
              )}
              {current.allowedActions.includes('activate') && (
                <Button onClick={() => void activate()}>Activate</Button>
              )}
              {current.allowedActions.includes('edit') && (
                <Button
                  ref={editRef}
                  variant="primary"
                  onClick={() => {
                    setError(null);
                    setEditing(current);
                  }}
                >
                  Edit package
                </Button>
              )}
            </div>
          </section>
        )}
      </div>

      {editing && (
        <PmPackageForm
          pkg={editing === 'new' ? null : editing}
          page={page}
          defaultClassId={classFilter}
          onSave={save}
          onClose={() => {
            setEditing(null);
            editRef.current?.focus();
          }}
        />
      )}
      {deactivating && current && (
        <ConfirmDialog
          title={`Deactivate ${current.name}?`}
          body="It is no longer offered for new alerts or schedules; existing schedules, alerts and SPKs keep it."
          confirmLabel="Deactivate"
          cancelLabel="Cancel"
          onCancel={() => setDeactivating(false)}
          onConfirm={() => void deactivate()}
        />
      )}
    </>
  );
}
