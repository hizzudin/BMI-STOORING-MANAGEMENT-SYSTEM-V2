'use client';

import {
  PmPackageRequestSchema,
  PmPackageUpdateRequestSchema,
  type PmPackage,
  type PmPackageListResponse,
  type PmPackageRequest,
  type PmPackageUpdateRequest,
} from '@bmi/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../kit/Button';
import { ConfirmDialog } from '../kit/ConfirmDialog';
import { Icon } from '../kit/Icon';

export type SaveRefusal = { message: string; field?: 'code' | 'preset' };

type DraftTask = { key: number; description: string };
let nextTaskKey = 0;

const newTask = (description = ''): DraftTask => ({
  key: (nextTaskKey += 1),
  description,
});

const numberOf = (text: string) => (text.trim() === '' ? null : Number(text));

/**
 * PMPackageForm (TASK-209, DEC-164, DEC-165): New package and Edit package. The class is fixed on
 * edit; a Towed class hides the interval in km; the preset is optional and keeps a named inactive
 * one; the task list drags by its grip and moves with the buttons for keyboard and touch.
 */
export function PmPackageForm({
  pkg,
  page,
  defaultClassId,
  onSave,
  onClose,
}: {
  pkg: PmPackage | null;
  page: PmPackageListResponse;
  /** The class filter's class, preselected for a new package when it is an active class. */
  defaultClassId: string;
  onSave: (
    body: PmPackageRequest | PmPackageUpdateRequest,
    isNew: boolean,
  ) => Promise<SaveRefusal | null>;
  onClose: () => void;
}) {
  const isNew = pkg === null;
  const titleId = useId();
  const codeId = useId();
  const nameId = useId();
  const classIdId = useId();
  const kmId = useId();
  const kmNoteId = useId();
  const daysId = useId();
  const presetIdId = useId();
  const presetHintId = useId();
  const codeErrorId = useId();
  const presetErrorId = useId();

  const offeredClasses = isNew ? page.classes.filter((one) => one.isActive) : page.classes;
  const [code, setCode] = useState(pkg?.code ?? '');
  const [name, setName] = useState(pkg?.name ?? '');
  const [classId, setClassId] = useState(() => {
    if (pkg) return String(pkg.vehicleClassId);
    return offeredClasses.some((one) => String(one.id) === defaultClassId) ? defaultClassId : '';
  });
  const [km, setKm] = useState(pkg?.intervalKm === null || pkg === null ? '' : String(pkg.intervalKm));
  const [days, setDays] = useState(pkg === null ? '180' : String(pkg.intervalDays));
  const [presetId, setPresetId] = useState(pkg?.presetId ? String(pkg.presetId) : '');
  const [tasks, setTasks] = useState<DraftTask[]>(() =>
    pkg
      ? pkg.tasks.map((task) => newTask(task.description))
      : [newTask()],
  );
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<'code' | 'preset' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [drag, setDrag] = useState<number | null>(null);
  const [pendingFocus, setPendingFocus] = useState<number | 'add' | null>(null);

  const codeRef = useRef<HTMLInputElement>(null);
  const presetRef = useRef<HTMLSelectElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const inputs = useRef(new Map<number, HTMLInputElement>());

  useEffect(() => {
    codeRef.current?.focus();
  }, []);

  useEffect(() => {
    if (pendingFocus === null) return;
    if (pendingFocus === 'add') addRef.current?.focus();
    else inputs.current.get(pendingFocus)?.focus();
    setPendingFocus(null);
  }, [pendingFocus, tasks]);

  const classRow = page.classes.find((one) => String(one.id) === classId);
  const towed = classRow?.unitKind === 'Towed';
  const edit = (change: () => void) => {
    change();
    setDirty(true);
  };
  const requestClose = () => {
    if (dirty) setConfirming(true);
    else onClose();
  };

  const presetOptions = page.presets.filter(
    (one) => one.active || String(one.id) === presetId,
  );

  const moveTo = (from: number, to: number) => {
    if (from === to || to < 0 || to >= tasks.length) return;
    const next = [...tasks];
    const [item] = next.splice(from, 1);
    if (!item) return;
    next.splice(to, 0, item);
    setTasks(next);
    setDirty(true);
    setPendingFocus(item.key);
    setAnnouncement(`Task moved to ${to + 1} of ${next.length}.`);
  };

  const remove = (index: number) => {
    setDirty(true);
    if (tasks.length === 1) {
      setTasks([newTask()]);
      setPendingFocus('add');
    } else {
      const next = tasks.filter((_, at) => at !== index);
      setTasks(next);
      setPendingFocus(next[Math.min(index, next.length - 1)]?.key ?? 'add');
    }
    setAnnouncement('Task removed.');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setErrorField(null);
    const body = {
      code,
      name,
      intervalKm: towed ? null : numberOf(km),
      intervalDays: numberOf(days) ?? Number.NaN,
      presetId: presetId === '' ? null : Number(presetId),
      tasks: tasks.map((task) => task.description),
    };
    const parsed = isNew
      ? PmPackageRequestSchema.safeParse({
          ...body,
          vehicleClassId: classId === '' ? undefined : Number(classId),
        })
      : PmPackageUpdateRequestSchema.safeParse({ ...body, version: pkg.version });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form.');
      return;
    }
    setBusy(true);
    const refusal = await onSave(parsed.data, isNew);
    setBusy(false);
    if (!refusal) return;
    setError(refusal.message);
    setErrorField(refusal.field ?? null);
    if (refusal.field === 'code') codeRef.current?.focus();
    if (refusal.field === 'preset') presetRef.current?.focus();
  };

  return (
    <div className="overlay" onClick={(event) => event.target === event.currentTarget && requestClose()}>
      <form
        className="dialog pm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        noValidate
        onSubmit={(event) => void submit(event)}
        onKeyDown={(event) => event.key === 'Escape' && requestClose()}
      >
        <h3 id={titleId}>{isNew ? 'New package' : 'Edit package'}</h3>
        <div className="field-pair">
          <div className="field">
            <label htmlFor={codeId}>Package code</label>
            <input
              ref={codeRef}
              id={codeId}
              className="input"
              value={code}
              maxLength={20}
              aria-invalid={errorField === 'code' ? true : undefined}
              aria-describedby={errorField === 'code' ? codeErrorId : undefined}
              onChange={(event) => edit(() => setCode(event.target.value))}
            />
            <span className="small muted">
              1 to 20 letters, digits, spaces, hyphens or underscores; unique per class in any case
            </span>
            {errorField === 'code' && (
              <p id={codeErrorId} className="refusal" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="field">
            <label htmlFor={classIdId}>Vehicle class</label>
            <select
              id={classIdId}
              className="input"
              value={classId}
              disabled={!isNew}
              aria-describedby={towed ? kmNoteId : undefined}
              onChange={(event) => edit(() => setClassId(event.target.value))}
            >
              <option value="">Choose a class</option>
              {offeredClasses.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
            <span className="small muted">Fixed after saving</span>
          </div>
        </div>
        <div className="field">
          <label htmlFor={nameId}>Name</label>
          <input
            id={nameId}
            className="input"
            value={name}
            maxLength={100}
            onChange={(event) => edit(() => setName(event.target.value))}
          />
        </div>
        <div className="field-pair">
          {!towed && (
            <div className="field">
              <label htmlFor={kmId}>Interval in km</label>
              <input
                id={kmId}
                className="input"
                inputMode="numeric"
                value={km}
                placeholder="10000"
                onChange={(event) => edit(() => setKm(event.target.value))}
              />
            </div>
          )}
          <div className="field">
            <label htmlFor={daysId}>Interval in days</label>
            <input
              id={daysId}
              className="input"
              inputMode="numeric"
              value={days}
              onChange={(event) => edit(() => setDays(event.target.value))}
            />
            {towed && (
              <span id={kmNoteId} className="small muted">
                A Towed class uses days only.
              </span>
            )}
          </div>
        </div>
        <div className="field">
          <label htmlFor={presetIdId}>SPK preset</label>
          <select
            ref={presetRef}
            id={presetIdId}
            className="input"
            value={presetId}
            aria-describedby={presetHintId}
            aria-invalid={errorField === 'preset' ? true : undefined}
            onChange={(event) => edit(() => setPresetId(event.target.value))}
          >
            <option value="">None</option>
            {presetOptions.map((one) => (
              <option key={one.id} value={one.id}>
                {one.name} v{one.version}
                {one.active ? '' : ' (inactive)'}
              </option>
            ))}
          </select>
          <span id={presetHintId} className="small muted">
            Optional. Alert rules refuses Save when a drafting package has no preset.
          </span>
          {errorField === 'preset' && (
            <p id={presetErrorId} className="refusal" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="field">
          <span className="label">Tasks</span>
          <div className="pm-tasks">
            {tasks.map((task, index) => (
              <div
                key={task.key}
                className="pm-task"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  if (drag === null) return;
                  moveTo(drag, index);
                  setDrag(null);
                }}
              >
                <span
                  className="grip"
                  draggable
                  aria-hidden="true"
                  title="Drag the task"
                  onDragStart={(event) => {
                    setDrag(index);
                    event.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => setDrag(null)}
                >
                  ⋮⋮
                </span>
                <span className="num">{index + 1}</span>
                <input
                  ref={(input) => {
                    if (input) inputs.current.set(task.key, input);
                    else inputs.current.delete(task.key);
                  }}
                  className="input"
                  aria-label={`Task ${index + 1}`}
                  value={task.description}
                  maxLength={200}
                  onChange={(event) =>
                    edit(() =>
                      setTasks((current) =>
                        current.map((one) =>
                          one.key === task.key
                            ? { ...one, description: event.target.value }
                            : one,
                        ),
                      ),
                    )
                  }
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Move task up"
                  title="Move task up"
                  disabled={index === 0}
                  onClick={() => moveTo(index, index - 1)}
                >
                  <Icon name="up" size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Move task down"
                  title="Move task down"
                  disabled={index === tasks.length - 1}
                  onClick={() => moveTo(index, index + 1)}
                >
                  <Icon name="down" size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove task"
                  title="Remove task"
                  onClick={() => remove(index)}
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            ))}
          </div>
          <div className="bar bar-start">
            <button
              ref={addRef}
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                const task = newTask();
                setTasks((current) => [...current, task]);
                setDirty(true);
                setPendingFocus(task.key);
                setAnnouncement('Task added.');
              }}
            >
              <Icon name="plus" size={16} />
              Add task
            </button>
            <span className="small muted">1 to 50 tasks, 1 to 200 characters each</span>
          </div>
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
        {error && !errorField && (
          <p className="refusal" role="alert">
            {error}
          </p>
        )}
        <div className="bar">
          <Button onClick={requestClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>
            Save package
          </Button>
        </div>
      </form>
      {confirming && (
        <ConfirmDialog
          title="Discard your changes?"
          body="The dialog goes back to the last saved version."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          onConfirm={onClose}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  );
}

