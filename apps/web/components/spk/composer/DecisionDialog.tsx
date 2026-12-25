'use client';

import type { WorkflowDecision } from '@bmi/shared';
import { useRef, useState } from 'react';
import type { SpksApi } from '../../../lib/spks-api';

const STALE = 'already decided or superseded — reload';

/** TASK-319 Task 8, REQ-SPK-022: the one decision command for a held split. */
export function DecisionDialog({
  api,
  spkId,
  decision,
  onClose,
  onDecided,
}: {
  api: Pick<SpksApi, 'decideSplit'>;
  spkId: number;
  decision: WorkflowDecision;
  onClose: () => void;
  onDecided: () => void;
}) {
  const [selected, setSelected] = useState<string[]>(
    decision.defaultBranchKey ? [decision.defaultBranchKey] : [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef<string | null>(null);
  const single = decision.mode === 'XOR';
  const toggle = (branchKey: string) => {
    setSelected((current) =>
      single
        ? [branchKey]
        : current.includes(branchKey)
          ? current.filter((keyItem) => keyItem !== branchKey)
          : [...current, branchKey],
    );
    setError(null);
  };
  const submit = async () => {
    if (selected.length === 0) {
      setError('Choose at least one branch.');
      return;
    }
    setBusy(true);
    key.current ??= crypto.randomUUID();
    const outcome = await api.decideSplit(
      spkId,
      decision.id,
      { branchKeys: selected },
      key.current,
    );
    setBusy(false);
    if (!outcome.ok) {
      key.current = null;
      setError(outcome.status === 409 ? STALE : outcome.message);
      return;
    }
    key.current = null;
    onDecided();
  };
  return (
    <div className="overlay-backdrop">
      <section
        className="decision-dialog card white"
        role="dialog"
        aria-modal="true"
        aria-labelledby="decision-title"
      >
        <h3 id="decision-title">Decide {decision.nodeTitle}</h3>
        <p className="small muted">
          {decision.mode} split · decider {decision.deciderRole}
        </p>
        <fieldset>
          <legend>Branches to take</legend>
          {decision.branches.map((branch) => (
            <label key={branch.branchKey} className="check flat">
              <input
                type={single ? 'radio' : 'checkbox'}
                name="decision-branches"
                checked={selected.includes(branch.branchKey)}
                disabled={busy || !decision.allowedActions.includes('decide')}
                onChange={() => toggle(branch.branchKey)}
              />
              {branch.toTitle} ({branch.branchKey})
            </label>
          ))}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <footer className="row">
          <button type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <span className="grow" />
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy || !decision.allowedActions.includes('decide')}
          >
            Decide…
          </button>
        </footer>
      </section>
    </div>
  );
}
