'use client';

import { startFromPreset, type ComposerModule, type SpkPreset } from '@bmi/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../kit/Button';
import { Icon } from '../kit/Icon';

/**
 * StartFromPreset (TASK-208, REQ-ENG-004, DEC-149, DEC-162 (5)): the active presets at their
 * newest version. With steps on the form it says what is replaced; a step whose module is no
 * longer offered is named and left out. Cancel, Escape and the scrim close it (C-14).
 */
export function StartFromPresetDialog({
  presets,
  modules,
  stepCount,
  onReplace,
  onClose,
}: {
  presets: readonly SpkPreset[];
  modules: readonly ComposerModule[];
  stepCount: number;
  onReplace: (preset: SpkPreset) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const fieldId = useId();
  const replaceId = useId();
  const leftOutId = useId();
  const selectRef = useRef<HTMLSelectElement>(null);
  const active = presets.filter((p) => p.status === 'Active');
  const [chosenId, setChosenId] = useState<number | null>(active[0]?.id ?? null);
  useEffect(() => selectRef.current?.focus(), []);

  const chosen = active.find((p) => p.id === chosenId) ?? null;
  const leftOut = chosen ? startFromPreset(chosen, modules).leftOut : [];
  const described = [stepCount > 0 ? replaceId : '', leftOut.length ? leftOutId : '']
    .filter(Boolean)
    .join(' ');

  return (
    <div className="overlay" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(event) => event.key === 'Escape' && onClose()}
      >
        <h3 id={titleId}>Start from preset</h3>
        <div className="field">
          <label htmlFor={fieldId}>Preset</label>
          {active.length === 0 ? (
            <p className="small muted">No preset is offered.</p>
          ) : (
            <select
              ref={selectRef}
              id={fieldId}
              className="input"
              value={chosenId ?? ''}
              aria-describedby={described || undefined}
              onChange={(event) => setChosenId(Number(event.target.value))}
            >
              {active.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} v{p.version}
                </option>
              ))}
            </select>
          )}
        </div>
        {stepCount > 0 && chosen && (
          <div className="note warn">
            <Icon name="alert" size={18} />
            <div id={replaceId}>
              This replaces the {stepCount} {stepCount === 1 ? 'step' : 'steps'} on the form. Title
              and category are filled only when empty; Vehicle goes to the workshop is set from the
              preset.
            </div>
          </div>
        )}
        {leftOut.length > 0 && (
          <div className="note">
            <Icon name="lock" size={18} />
            <div id={leftOutId}>
              {leftOut.map((step) => `Step ${step.stepNo} ${step.name}`).join(', ')}{' '}
              {leftOut.length === 1
                ? 'is left out: its module is no longer offered.'
                : 'are left out: their modules are no longer offered.'}
            </div>
          </div>
        )}
        <div className="bar">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!chosen} onClick={() => chosen && onReplace(chosen)}>
            Replace steps
          </Button>
        </div>
      </div>
    </div>
  );
}
