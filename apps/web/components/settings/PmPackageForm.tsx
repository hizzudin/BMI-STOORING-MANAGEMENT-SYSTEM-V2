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

export type PmField = 'code' | 'name' | 'class' | 'km' | 'days' | 'preset' | 'tasks';
export type SaveRefusal = { message: string; field?: PmField };

type DraftTask = { key: number; description: string };
type FocusTarget =
  | { kind: 'input'; key: number }
  | { kind: 'add' }
  | { kind: 'button'; key: number; action: 'up' | 'down' | 'remove' };
let nextTaskKey = 0;

const newTask = (description = ''): DraftTask => ({
  key: (nextTaskKey += 1),
  description,
});

/** DEC-165 N12: "10.000" is ten thousand, never ten; a decimal or a letter is no interval. */
const integerOf = (text: string) => {
  const cleaned = text.replace(/[.\s]/g, '');
  return /^\d+$/.test(cleaned) ? Number(cleaned) : Number.NaN;
};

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
  const codeHintId = useId();
  const nameId = useId();
  const classIdId = useId();
  const kmId = useId();
  const kmNoteId = useId();
  const daysId = useId();
  const presetIdId = useId();
  const presetHintId = useId();
  const errorId = useId();

  const offeredClasses = isNew ? page.classes.filter((one) => one.isActive) : page.classes;
  const [code, setCode] = useState(pkg?.code ?? '');
  const [name, setName] = useState(pkg?.name ?? '');
  const [classId, setClassId] = useState(() => {
    if (pkg) return String(pkg.vehicleClassId);
    return offeredClasses.some((one) => String(one.id) === defaultClassId) ? defaultClassId : '';
  });
  const [km, setKm] = useState(
    pkg?.intervalKm === null || pkg === null ? '' : String(pkg.intervalKm),
  );
  const [days, setDays] = useState(pkg === null ? '180' : String(pkg.intervalDays));
  const [presetId, setPresetId] = useState(pkg?.presetId ? String(pkg.presetId) : '');
  const [tasks, setTasks] = useState<DraftTask[]>(() =>
    pkg ? pkg.tasks.map((task) => newTask(task.description)) : [newTask()],
  );
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<PmField | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [drag, setDrag] = useState<number | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);

  const formRef = useRef<HTMLFormElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const classRef = useRef<HTMLSelectElement>(null);
  const kmRef = useRef<HTMLInputElement>(null);
  const daysRef = useRef<HTMLInputElement>(null);
  const presetRef = useRef<HTMLSelectElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const inputs = useRef(new Map<number, HTMLInputElement>());
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    codeRef.current?.focus();
  }, []);

  // DEC-165 S7: a reloaded package (a stale 409) resets the form to the saved record.
  useEffect(() => {
    if (!pkg) return;
    setCode(pkg.code);
    setName(pkg.name);
    setClassId(String(pkg.vehicleClassId));
    setKm(pkg.intervalKm === null ? '' : String(pkg.intervalKm));
    setDays(String(pkg.intervalDays));
    setPresetId(pkg.presetId ? String(pkg.presetId) : '');
    setTasks(pkg.tasks.map((task) => newTask(task.description)));
    setDirty(false);
  }, [pkg?.id, pkg?.version]);

  // DEC-165 S11: focus containment while the dialog is open; the confirm dialog owns focus itself.
  useEffect(() => {
    if (confirming) return;
    const node = formRef.current;
    if (!node) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const focusable = [
        ...node.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]',
        ),
      ];
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    node.addEventListener('keydown', onKey);
    return () => node.removeEventListener('keydown', onKey);
  }, [confirming]);

  // DEC-165 N3: Move keeps focus on its button, Remove on the next Remove, Add on the new input.
  useEffect(() => {
    if (!focusTarget) return;
    if (focusTarget.kind === 'add') addRef.current?.focus();
    else if (focusTarget.kind === 'input') inputs.current.get(focusTarget.key)?.focus();
    else {
      const wanted = buttons.current.get(`${focusTarget.key}:${focusTarget.action}`);
      if (wanted && !wanted.disabled) wanted.focus();
      else {
        const other = buttons.current.get(
          `${focusTarget.key}:${focusTarget.action === 'up' ? 'down' : 'up'}`,
        );
        (other && !other.disabled ? other : addRef.current)?.focus();
      }
    }
    setFocusTarget(null);
  }, [focusTarget, tasks]);

  const classRow = page.classes.find((one) => String(one.id) === classId);
  const towed = classRow?.unitKind === 'Towed';
  const edit = (change: () => void) => {
    change();
    setDirty(true);
    setError(null);
    setErrorField(null);
  };
  const requestClose = () => {
    if (dirty) setConfirming(true);
    else onClose();
  };

  const presetOptions = page.presets.filter((one) => one.active || String(one.id) === presetId);

  const describedBy = (field: PmField, hint?: string) => {
    const ids = [hint, errorField === field ? errorId : undefined].filter(Boolean);
    return ids.length ? ids.join(' ') : undefined;
  };
  const invalid = (field: PmField) => (errorField === field ? true : undefined);
  const focusField = (field: PmField) => {
    if (field === 'code') codeRef.current?.focus();
    else if (field === 'name') nameRef.current?.focus();
    else if (field === 'class') classRef.current?.focus();
    else if (field === 'km') kmRef.current?.focus();
    else if (field === 'days') daysRef.current?.focus();
    else if (field === 'preset') presetRef.current?.focus();
    else {
      const first = tasks[0] ? inputs.current.get(tasks[0].key) : undefined;
      (first ?? addRef.current)?.focus();
    }
  };
  const errorLine = (field: PmField) =>
    errorField === field ? (
      <p id={errorId} className="refusal" role="alert">
        {error}
      </p>
    ) : null;

  const moveTo = (from: number, to: number) => {
    if (from === to || to < 0 || to >= tasks.length) return;
    const next = [...tasks];
    const [item] = next.splice(from, 1);
    if (!item) return;
    next.splice(to, 0, item);
    setTasks(next);
    setDirty(true);
    setFocusTarget({ kind: 'button', key: item.key, action: to < from ? 'up' : 'down' });
    setAnnouncement(`Task moved to ${to + 1} of ${next.length}.`);
  };

  const remove = (index: number) => {
    setDirty(true);
    if (tasks.length === 1) {
      const replacement = newTask();
      setTasks([replacement]);
      setFocusTarget({ kind: 'input', key: replacement.key });
    } else {
      const next = tasks.filter((_, at) => at !== index);
      const target = next[Math.min(index, next.length - 1)];
      setTasks(next);
      setFocusTarget(
        target ? { kind: 'button', key: target.key, action: 'remove' } : { kind: 'add' },
      );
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
      intervalKm: towed ? null : km.trim() === '' ? null : integerOf(km),
      intervalDays: days.trim() === '' ? Number.NaN : integerOf(days),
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
      const issue = parsed.error.issues[0];
      const path = String(issue?.path[0] ?? 'code');
      const field: PmField =
        path === 'vehicleClassId'
          ? 'class'
          : path === 'intervalKm'
            ? 'km'
            : path === 'intervalDays'
              ? 'days'
              : path === 'presetId'
                ? 'preset'
                : path === 'tasks'
                  ? 'tasks'
                  : path === 'name'
                    ? 'name'
                    : 'code';
      setError(issue?.message ?? 'Check the form.');
      setErrorField(field);
      focusField(field);
      return;
    }
    setBusy(true);
    const refusal = await onSave(parsed.data, isNew);
    setBusy(false);
    if (!refusal) return;
    setError(refusal.message);
    setErrorField(refusal.field ?? null);
    if (refusal.field) focusField(refusal.field);
  };

  return (
    <div
      className="overlay"
      onClick={(event) => event.target === event.currentTarget && requestClose()}
    >
      <form
        ref={formRef}
        className="dialog pm-dialog"
        role="dialog"
        aria-modal={confirming ? undefined : true}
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
              aria-invalid={invalid('code')}
              aria-describedby={describedBy('code', codeHintId)}
              onChange={(event) => edit(() => setCode(event.target.value))}
            />
            <span id={codeHintId} className="small muted">
              1 to 20 letters, digits, spaces, hyphens or underscores; unique per class in any case
            </span>
            {errorLine('code')}
          </div>
          <div className="field">
            <label htmlFor={classIdId}>Vehicle class</label>
            <select
              ref={classRef}
              id={classIdId}
              className="input"
              value={classId}
              disabled={!isNew}
              aria-invalid={invalid('class')}
              aria-describedby={describedBy('class', towed ? kmNoteId : undefined)}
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
            {errorLine('class')}
          </div>
        </div>
        <div className="field">
          <label htmlFor={nameId}>Name</label>
          <input
            ref={nameRef}
            id={nameId}
            className="input"
            value={name}
            maxLength={100}
            aria-invalid={invalid('name')}
            aria-describedby={describedBy('name')}
            onChange={(event) => edit(() => setName(event.target.value))}
          />
          {errorLine('name')}
        </div>
        <div className="field-pair">
          {!towed && (
            <div className="field">
              <label htmlFor={kmId}>Interval in km</label>
              <input
                ref={kmRef}
                id={kmId}
                className="input"
                inputMode="numeric"
                value={km}
                placeholder="10000"
                aria-invalid={invalid('km')}
                aria-describedby={describedBy('km')}
                onChange={(event) => edit(() => setKm(event.target.value))}
              />
              {errorLine('km')}
              <span className="small muted">Empty for a Towed class: it takes days only.</span>
            </div>
          )}
          <div className="field">
            <label htmlFor={daysId}>Interval in days</label>
            <input
              ref={daysRef}
              id={daysId}
              className="input"
              inputMode="numeric"
              value={days}
              aria-invalid={invalid('days')}
              aria-describedby={describedBy('days')}
              onChange={(event) => edit(() => setDays(event.target.value))}
            />
            {towed && (
              <span id={kmNoteId} className="small muted">
                A Towed class uses days only.
              </span>
            )}
            {errorLine('days')}
          </div>
        </div>
        <div className="field">
          <label htmlFor={presetIdId}>SPK preset</label>
          <select
            ref={presetRef}
            id={presetIdId}
            className="input"
            value={presetId}
            aria-invalid={invalid('preset')}
            aria-describedby={describedBy('preset', presetHintId)}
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
          {errorLine('preset')}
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
                  <Icon name="grip" size={14} />
                </span>
                <span className="num">{index + 1}</span>
                <input
                  ref={(input) => {
                    if (input) inputs.current.set(task.key, input);
                    else inputs.current.delete(task.key);
                  }}
                  className="input"
                  aria-label={`Task ${index + 1}`}
                  aria-invalid={invalid('tasks')}
                  aria-describedby={describedBy('tasks')}
                  value={task.description}
                  maxLength={200}
                  onChange={(event) =>
                    edit(() =>
                      setTasks((current) =>
                        current.map((one) =>
                          one.key === task.key ? { ...one, description: event.target.value } : one,
                        ),
                      ),
                    )
                  }
                />
                <button
                  ref={(button) => {
                    if (button) buttons.current.set(`${task.key}:up`, button);
                    else buttons.current.delete(`${task.key}:up`);
                  }}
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
                  ref={(button) => {
                    if (button) buttons.current.set(`${task.key}:down`, button);
                    else buttons.current.delete(`${task.key}:down`);
                  }}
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
                  ref={(button) => {
                    if (button) buttons.current.set(`${task.key}:remove`, button);
                    else buttons.current.delete(`${task.key}:remove`);
                  }}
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
                setFocusTarget({ kind: 'input', key: task.key });
                setAnnouncement('Task added.');
              }}
            >
              <Icon name="plus" size={16} />
              Add task
            </button>
            <span className="small muted">
              1 to 50 tasks, 1 to 200 characters each; drag a task or use Move up and Move down
            </span>
          </div>
          {errorLine('tasks')}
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
          <Button
            ref={cancelRef}
            onClick={() => {
              if (confirming) {
                setConfirming(false);
                requestAnimationFrame(() => cancelRef.current?.focus());
              } else requestClose();
            }}
          >
            Cancel
          </Button>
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
          onCancel={() => {
            setConfirming(false);
            requestAnimationFrame(() => cancelRef.current?.focus());
          }}
        />
      )}
    </div>
  );
}
