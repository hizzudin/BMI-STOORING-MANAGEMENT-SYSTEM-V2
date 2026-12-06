'use client';

import {
  SPK_CATEGORIES,
  type AssignmentModule,
  type SpkCategory,
  type SpkPreset,
  type SpkPresetListResponse,
} from '@bmi/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SpkPresetsApi } from '../../lib/spk-presets-api';
import { roleLabel } from '../access/UsersRoles';
import { Button } from '../kit/Button';
import { ConfirmDialog } from '../kit/ConfirmDialog';
import { Icon } from '../kit/Icon';
import { Refusal } from '../kit/SidePanel';
import { StatusPill } from '../kit/StatusPill';
import { PageHead } from '../shell/AppShell';
import { ModuleIcon } from '../spk/ModulePalette';
import { RenamePresetDialog } from './RenamePresetDialog';

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

type ModuleNames = Pick<AssignmentModule, 'code' | 'name' | 'icon'>;

const usedByText = (preset: SpkPreset) =>
  preset.usedBy.map((use) => `${use.kind} ${use.name}`).join(', ');

/** A step's typed values, as one line under its name. */
const detailsText = (details: Record<string, unknown>) =>
  Object.values(details)
    .filter((value) => value !== null && value !== undefined && String(value).trim() !== '')
    .map(String)
    .join(' · ');

/**
 * SettingsSPKPresets (TASK-208, REQ-REG-003, DEC-162, DEC-163): every preset at its newest version.
 * Rename and Deactivate act on every version; the steps change only through Create SPK (Edit steps)
 * and Save as preset, which adds a version. Each control comes from allowedActions (DEC-93).
 */
export function SpkPresets({ api }: { api: SpkPresetsApi }) {
  const [page, setPage] = useState<SpkPresetListResponse | null>(null);
  const [modules, setModules] = useState<ModuleNames[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<SpkCategory | ''>('');
  const [renaming, setRenaming] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const renameRef = useRef<HTMLButtonElement>(null);
  // NFR-01: one key per change; a retry of the same change sends the same key.
  const attempt = useRef<{ what: string; key: string } | null>(null);
  const keyFor = (what: string) => {
    if (attempt.current?.what !== what) attempt.current = { what, key: newKey() };
    return attempt.current.key;
  };

  const load = useCallback(
    async (select?: number) => {
      const outcome = await api.list();
      if (!outcome.ok) return setLoadError(outcome.message);
      setPage(outcome.data);
      setSelected((current) => {
        const wanted = select ?? current;
        const presets = outcome.data.presets;
        return presets.some((p) => p.id === wanted) ? (wanted ?? null) : (presets[0]?.id ?? null);
      });
      return undefined;
    },
    [api],
  );

  useEffect(() => {
    void load();
    void (async () => {
      const outcome = await api.modules();
      if (outcome.ok) setModules(outcome.data.items);
    })();
  }, [api, load]);

  const head = (
    <PageHead
      crumb="Settings"
      title="SPK presets"
      actions={
        <>
          <a className="btn btn-secondary" href="/settings">
            Back to Settings
          </a>
          {page?.allowedActions.includes('compose') && (
            <a className="btn btn-primary" href="/spk/new?from=presets">
              <Icon name="plus" size={16} />
              New preset
            </a>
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
  const shown = page.presets.filter(
    (p) =>
      (needle === '' || p.name.toLowerCase().includes(needle)) &&
      (category === '' || p.category === category),
  );
  const current = page.presets.find((p) => p.id === selected) ?? null;
  const moduleOf = (code: string) => modules.find((m) => m.code === code);
  const choose = (id: number) => {
    setSelected(id);
    setError(null);
  };

  const rename = async (name: string): Promise<string | null> => {
    if (!current) return null;
    const body = { name, currentName: current.name };
    const outcome = await api.rename(current.id, body, keyFor(JSON.stringify(['rename', body])));
    if (!outcome.ok) {
      // NFR-03: a changed preset is shown again, so the next try sends its fresh name.
      if (outcome.status === 409) await load(current.id);
      return outcome.message;
    }
    attempt.current = null;
    setRenaming(false);
    await load(current.id);
    renameRef.current?.focus();
    return null;
  };

  const deactivate = async () => {
    setDeactivating(false);
    if (!current) return;
    const outcome = await api.deactivate(
      current.id,
      keyFor(JSON.stringify(['deactivate', current.id])),
    );
    if (!outcome.ok) {
      setError(outcome.message);
      if (outcome.status === 409) await load(current.id);
      return undefined;
    }
    attempt.current = null;
    await load(current.id);
    return undefined;
  };

  return (
    <>
      {head}
      <div className="master-detail">
        <div>
          <div className="preset-filters">
            <input
              type="search"
              className="input search"
              aria-label="Search presets"
              placeholder="Search presets"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="input auto"
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value as SpkCategory | '')}
            >
              <option value="">All categories</option>
              {SPK_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Preset</th>
                  <th>Category</th>
                  <th className="num">Steps</th>
                  <th>Version</th>
                  <th>Used by</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr
                    key={p.id}
                    aria-selected={p.id === selected}
                    className={p.id === selected ? 'sel' : undefined}
                    tabIndex={0}
                    onClick={() => choose(p.id)}
                    onKeyDown={(event) => {
                      // C-07: a row is selected by keyboard too.
                      if (event.key !== 'Enter' && event.key !== ' ') return;
                      event.preventDefault();
                      choose(p.id);
                    }}
                  >
                    <td>
                      <b>{p.name}</b>
                    </td>
                    <td>{p.category}</td>
                    <td className="num">{p.steps.length}</td>
                    <td>v{p.version}</td>
                    <td className={p.usedBy.length ? undefined : 'muted'}>
                      {p.usedBy.length ? usedByText(p) : '-'}
                    </td>
                    <td>
                      <StatusPill tone={p.status === 'Active' ? 'success' : 'neutral'}>
                        {p.status}
                      </StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown.length === 0 && (
              <p className="small muted">
                {page.presets.length === 0
                  ? 'No preset yet: save one from Create SPK with Save as preset.'
                  : 'No preset matches.'}
              </p>
            )}
          </div>
        </div>
        {current && (
          <section className="panel" aria-label="SPK preset">
            <h2 className="preset-title">
              {current.name} <StatusPill tone="info">v{current.version}</StatusPill>
              {current.status === 'Inactive' && <StatusPill tone="neutral">Inactive</StatusPill>}
            </h2>
            {current.status === 'Inactive' && (
              <div className="note">
                <Icon name="lock" size={18} />
                <div>
                  Not offered to start an SPK from or to pick in a master. SPKs keep their steps.
                  Save as preset with this name adds a new active version.
                </div>
              </div>
            )}
            <dl className="preset-facts">
              <div>
                <dt>Version</dt>
                <dd>{current.version}</dd>
              </div>
              <div>
                <dt>Category</dt>
                <dd>{current.category}</dd>
              </div>
              <div>
                <dt>Vehicle goes to the workshop</dt>
                <dd>{current.requiresDowntime ? 'Yes' : 'No'}</dd>
              </div>
            </dl>
            <div className="field">
              <span className="label">Used by</span>
              {current.usedBy.length ? (
                <>
                  <div>{usedByText(current)}</div>
                  <div className="small muted">Follows the newest version of this preset</div>
                </>
              ) : (
                <div className="muted">Nothing uses this preset</div>
              )}
            </div>
            <span className="label" id="preset-steps-label">
              Steps
            </span>
            <ol className="preset-steps" aria-labelledby="preset-steps-label">
              {current.steps.map((step) => {
                const module = moduleOf(step.module);
                const details = detailsText(step.details);
                return (
                  <li key={step.sequenceNo}>
                    <span className="num">{step.sequenceNo}</span>
                    <ModuleIcon icon={module?.icon ?? null} />
                    <div className="grow">
                      <b>{module?.name ?? step.module}</b>
                      {(details || step.isOptional) && (
                        <div className="small muted">
                          {[details, step.isOptional ? 'Optional' : ''].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    <span className="step-role-pills">
                      {step.executorRoles.map((role) => (
                        <StatusPill key={role} tone="info">
                          {roleLabel(role)}
                        </StatusPill>
                      ))}
                    </span>
                  </li>
                );
              })}
            </ol>
            <Refusal message={error} />
            <div className="bar">
              {current.allowedActions.includes('deactivate') && (
                <Button variant="danger" onClick={() => setDeactivating(true)}>
                  Deactivate
                </Button>
              )}
              {current.allowedActions.includes('rename') && (
                <Button ref={renameRef} onClick={() => setRenaming(true)}>
                  Rename
                </Button>
              )}
              {page.allowedActions.includes('compose') && (
                <a className="btn btn-primary" href={`/spk/new?preset=${current.id}&from=presets`}>
                  Edit steps in Create SPK
                </a>
              )}
            </div>
          </section>
        )}
      </div>

      {renaming && current && (
        <RenamePresetDialog
          name={current.name}
          onRename={rename}
          onClose={() => {
            setRenaming(false);
            renameRef.current?.focus();
          }}
        />
      )}
      {deactivating && current && (
        <ConfirmDialog
          title={`Deactivate ${current.name}?`}
          body="No new SPK can start from it and no master can pick it; SPKs keep their steps and masters that name it keep it."
          confirmLabel="Deactivate"
          cancelLabel="Cancel"
          onCancel={() => setDeactivating(false)}
          onConfirm={() => void deactivate()}
        />
      )}
    </>
  );
}
