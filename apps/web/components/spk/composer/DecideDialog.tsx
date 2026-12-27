'use client';

import type { WorkflowDecision } from '@bmi/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../kit/Button';

export interface DecideResult {
  ok: boolean;
  message?: string;
}

/**
 * TASK-319/DEC-198/R-22: the sole held-split decision surface (FLW-PLN-14, AC-SPK-018/019).
 * A radio for XOR (exactly one) and checkboxes for OR (at least one); a marked default is only
 * pre-selected, never auto-confirmed. Cancel/Esc changes nothing; Confirm is the only action that
 * sends the decision; a finality 409 is shown verbatim and the dialog changes nothing.
 */
export function DecideDialog({
  decision,
  onCancel,
  onConfirm,
}: {
  decision: WorkflowDecision;
  onCancel: () => void;
  onConfirm: (branchKeys: string[]) => Promise<DecideResult>;
}) {
  const id = useId();
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLElement>('input,button')?.focus();
    return () => previous?.focus();
  }, []);
  const [chosen, setChosen] = useState<string[]>(() =>
    decision.defaultBranchKey ? [decision.defaultBranchKey] : [],
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mode = decision.mode === 'OR' ? 'OR' : 'XOR';
  const exact =
    mode === 'XOR'
      ? 'Choose exactly one branch for an XOR split.'
      : 'Choose at least one branch for an OR split.';

  const toggle = (branchKey: string, checked: boolean) => {
    if (mode === 'XOR') setChosen(checked ? [branchKey] : []);
    else
      setChosen((current) =>
        checked
          ? [...new Set([...current, branchKey])]
          : current.filter((one) => one !== branchKey),
      );
    setError(null);
  };

  const confirm = async () => {
    if (mode === 'XOR' && chosen.length !== 1) return setError(exact);
    if (mode === 'OR' && chosen.length < 1) return setError(exact);
    setBusy(true);
    try {
      const outcome = await onConfirm(chosen);
      if (!outcome.ok) {
        setError(outcome.message ?? 'The split could not be decided.');
        return;
      }
      onCancel();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={dialog}
      className="composer-decide-dialog card white"
      role="dialog"
      aria-modal="true"
      aria-label="Decide split"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onCancel();
        }
        if (event.key === 'Tab' && dialog.current) {
          const focusables = [
            ...dialog.current.querySelectorAll<HTMLElement>(
              'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])',
            ),
          ];
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }
      }}
    >
      <h3>
        Decide {mode} split · {decision.nodeTitle}
      </h3>
      <p className="small">{exact}</p>
      <fieldset>
        <legend>Branches</legend>
        {decision.branches.map((branch) => {
          const inputId = `${id}-${branch.branchKey}`;
          const inputType = mode === 'XOR' ? 'radio' : 'checkbox';
          return (
            <div key={branch.branchKey} className="composer-decide-branch">
              <input
                id={inputId}
                type={inputType}
                name={`${id}-decision`}
                checked={chosen.includes(branch.branchKey)}
                disabled={busy}
                onChange={(event) => toggle(branch.branchKey, event.target.checked)}
              />
              <label htmlFor={inputId}>
                <b>{branch.branchKey}</b> → {branch.toTitle}
                {branch.isDefault ? ' · default' : ''}
                {' · '}
                condition result:{' '}
                {branch.conditionResult === true
                  ? 'true'
                  : branch.conditionResult === false
                    ? 'false'
                    : 'not evaluated'}
                {branch.active === true
                  ? ' · Active'
                  : branch.active === false
                    ? ' · Not taken'
                    : ''}
              </label>
            </div>
          );
        })}
      </fieldset>
      <section aria-label="Condition snapshot context">
        <h4>Snapshot context</h4>
        <p className="small">
          Decider role: {decision.deciderRole}
          {decision.defaultBranchKey
            ? ` · marked default: ${decision.defaultBranchKey}`
            : ' · no default marked'}
        </p>
        <pre className="small">{JSON.stringify(decision.conditionSnapshot ?? {}, null, 2)}</pre>
      </section>
      {decision.decidedBy && (
        <p className="small">
          Decided by {decision.decidedBy.name} · {decision.source ?? 'Manual'}
          {decision.decidedAt ? ` · ${decision.decidedAt}` : ''}
        </p>
      )}
      {error && (
        <p className="refusal" role="alert">
          {error}
        </p>
      )}
      <div className="composer-decide-actions">
        <Button disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" disabled={busy} onClick={() => void confirm()}>
          Confirm
        </Button>
      </div>
    </div>
  );
}
