'use client';

import type { ComposerModule, ComposerStep } from '@bmi/shared';
import { Fragment, useEffect, useRef, useState, type DragEvent } from 'react';
import { MODULE_DRAG } from './ModulePalette';
import { StepCard } from './StepCard';

/** DataTransfer type a step card carries while dragged to another place (AC-REG-004). */
const STEP_DRAG = 'application/x-bmi-step';

/** REQ-REG-001: a new step takes every role of its module, the Planner verifies, values empty. */
export function newStep(module: ComposerModule): ComposerStep {
  return {
    module: module.code,
    executorRoles: [...module.executorRoles],
    verifierRole: 'Planner',
    isOptional: false,
    options: {},
    details: {},
  };
}

let lastKey = 0;
const freshKey = () => `step-${++lastKey}`;

type FocusTarget = 'heading' | 'Move step up' | 'Move step down' | 'Remove step' | 'palette';
type Pending = { key: string; target: FocusTarget } | null;

const insertAt = <T,>(list: readonly T[], at: number, item: T) => [
  ...list.slice(0, at),
  item,
  ...list.slice(at),
];
const moveTo = <T,>(list: readonly T[], from: number, to: number) =>
  insertAt(
    list.filter((_, index) => index !== from),
    to,
    list[from] as T,
  );

/** After a move the focus stays on the same button, or on the other one when it is disabled. */
const moveFocus = (by: -1 | 1, to: number, count: number): FocusTarget => {
  if (to === 0) return 'Move step down';
  if (to === count - 1) return 'Move step up';
  return by === -1 ? 'Move step up' : 'Move step down';
};

/**
 * TASK-207 (REQ-SPK-017, REQ-REG-001, AC-REG-004): the step list of Create SPK. A step's number
 * is its place; Move up and Move down, and dragging, change the place and keep the details.
 */
export function StepComposer({
  steps,
  modules,
  readOnly,
  onChange,
}: {
  steps: readonly ComposerStep[];
  modules: readonly ComposerModule[];
  readOnly: boolean;
  onChange: (steps: ComposerStep[]) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  // A stable key per step, moved with it, so a card keeps its focus and its typed text.
  const keys = useRef<string[]>([]);
  while (keys.current.length < steps.length) keys.current.push(freshKey());
  if (keys.current.length > steps.length) keys.current = keys.current.slice(0, steps.length);
  const pending = useRef<Pending>(null);
  const seen = useRef(steps.length);
  const [dragging, setDragging] = useState(false);
  // DEC-161: the card being dragged, the zone under the pointer, the step that just landed.
  const [draggedKey, setDraggedKey] = useState<string | null>(null);
  const [overAt, setOverAt] = useState<number | null>(null);
  const [landedKey, setLandedKey] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  const moduleOf = (step: ComposerStep) => modules.find((module) => module.code === step.module);
  const nameOf = (step: ComposerStep) => moduleOf(step)?.name ?? step.module;

  useEffect(() => {
    const focus = (key: string, target: FocusTarget) => {
      if (target === 'palette') {
        // S8: with no step left, the palette's first Add step.
        document.querySelector<HTMLElement>('button[aria-label^="Add step: "]')?.focus();
        return;
      }
      const card = listRef.current?.querySelector(`[data-step-key="${key}"]`);
      const selector =
        target === 'heading' ? '[data-testid="step-name"]' : `button[aria-label="${target}"]`;
      card?.querySelector<HTMLElement>(selector)?.focus();
    };
    if (pending.current) {
      focus(pending.current.key, pending.current.target);
    } else if (steps.length === seen.current + 1) {
      // A step the palette added at the end.
      const last = steps[steps.length - 1] as ComposerStep;
      focus(keys.current[steps.length - 1] as string, 'heading');
      setLandedKey(keys.current[steps.length - 1] as string);
      setMessage(
        `${modules.find((m) => m.code === last.module)?.name ?? last.module} added as step ${steps.length}.`,
      );
    }
    pending.current = null;
    seen.current = steps.length;
  }, [steps, modules]);

  // A drag that ends anywhere (dropped elsewhere, or cancelled with Esc) puts the zones away;
  // a palette row's dragend bubbles to the document too.
  useEffect(() => {
    if (!dragging) return undefined;
    const stop = () => endDrag();
    document.addEventListener('dragend', stop);
    return () => document.removeEventListener('dragend', stop);
  }, [dragging]);

  // DEC-161: the zones show as soon as a palette row starts to drag, before it reaches the list.
  useEffect(() => {
    if (readOnly) return undefined;
    const start = (event: globalThis.DragEvent) => {
      if (Array.from(event.dataTransfer?.types ?? []).includes(MODULE_DRAG)) setDragging(true);
    };
    document.addEventListener('dragstart', start);
    return () => document.removeEventListener('dragstart', start);
  }, [readOnly]);

  function endDrag() {
    setDragging(false);
    setDraggedKey(null);
    setOverAt(null);
  }

  const commit = (next: ComposerStep[], nextKeys: string[], focus: Pending = null) => {
    keys.current = nextKeys;
    pending.current = focus;
    seen.current = next.length;
    onChange(next);
  };

  const move = (from: number, by: -1 | 1) => {
    const to = from + by;
    const step = steps[from] as ComposerStep;
    commit(moveTo(steps, from, to), moveTo(keys.current, from, to), {
      key: keys.current[from] as string,
      target: moveFocus(by, to, steps.length),
    });
    setMessage(`${nameOf(step)} moved to step ${to + 1} of ${steps.length}.`);
  };

  const remove = (at: number) => {
    const nextKeys = keys.current.filter((_, index) => index !== at);
    const neighbour = nextKeys[at] ?? nextKeys[at - 1];
    commit(
      steps.filter((_, index) => index !== at),
      nextKeys,
      { key: neighbour ?? '', target: neighbour ? 'Remove step' : 'palette' },
    );
    setMessage(`Step ${at + 1} removed.`);
  };

  const drop = (at: number, event: DragEvent) => {
    event.preventDefault();
    endDrag();
    const code = event.dataTransfer.getData(MODULE_DRAG);
    const from = event.dataTransfer.getData(STEP_DRAG);
    if (code) {
      const module = modules.find((found) => found.code === code && found.offered);
      if (!module) return;
      const key = freshKey();
      commit(insertAt(steps, at, newStep(module)), insertAt(keys.current, at, key), {
        key,
        target: 'heading',
      });
      setLandedKey(key);
      setMessage(`${module.name} added as step ${at + 1}.`);
      return;
    }
    const index = from === '' ? -1 : Number(from);
    const step = steps[index];
    if (!step) return;
    const to = at > index ? at - 1 : at;
    if (to === index) return;
    const key = keys.current[index] as string;
    commit(moveTo(steps, index, to), moveTo(keys.current, index, to), { key, target: 'heading' });
    setLandedKey(key);
    setMessage(`${nameOf(step)} moved to step ${to + 1} of ${steps.length}.`);
  };

  const zone = (at: number) => (
    <div
      className={overAt === at ? 'drop step-drop is-over' : 'drop step-drop'}
      data-testid="drop-zone"
      aria-hidden="true"
      onDragOver={(event) => event.preventDefault()}
      onDragEnter={() => setOverAt(at)}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOverAt((current) => (current === at ? null : current));
        }
      }}
      onDrop={(event) => drop(at, event)}
    >
      Drop here
    </div>
  );

  return (
    <>
      <div
        ref={listRef}
        role="list"
        aria-label="Steps"
        className="step-list"
        onDragEnter={readOnly ? undefined : () => setDragging(true)}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null) && !draggedKey) {
            endDrag();
          }
        }}
      >
        {steps.map((step, index) => (
          <Fragment key={keys.current[index]}>
            {dragging && zone(index)}
            <StepCard
              stepKey={keys.current[index] as string}
              step={step}
              module={moduleOf(step)}
              number={index + 1}
              count={steps.length}
              readOnly={readOnly}
              onChange={(changed) =>
                commit(
                  steps.map((s, i) => (i === index ? changed : s)),
                  keys.current,
                )
              }
              onMove={(by) => move(index, by)}
              onRemove={() => remove(index)}
              dragged={draggedKey === keys.current[index]}
              landed={landedKey === keys.current[index]}
              onLanded={() => setLandedKey(null)}
              onDragStart={(event) => {
                event.dataTransfer.setData(STEP_DRAG, String(index));
                event.dataTransfer.effectAllowed = 'move';
                setDragging(true);
                setDraggedKey(keys.current[index] as string);
              }}
              onDragEnd={endDrag}
            />
          </Fragment>
        ))}
        {dragging && zone(steps.length)}
        {!dragging && !readOnly && steps.length === 0 && (
          <p className="drop">Drag a module here or press Add step.</p>
        )}
      </div>
      <p className="sr-only" aria-live="polite" data-testid="composer-live">
        {message}
      </p>
    </>
  );
}
