'use client';

import type { SpkDetailStep, StepAssignees, StepAssignRequest } from '@bmi/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { newIdempotencyKey, type StepsApi } from '../../lib/steps-api';
import { Button } from '../kit/Button';
import { Refusal } from '../kit/SidePanel';
import { personText } from './spk-format';

const REASON_NEEDED = 'Write a reason to reassign the step.';

/**
 * REQ-ENG-011, AC-ENG-006, DEC-156, the AssignStep artboard: pick an active user who can execute
 * the step; a reassign needs a reason. The request carries the assignee the list was read with
 * (DEC-158), so a change meanwhile answers 409: its sentence shows and the SPK reloads.
 */
export function AssignStepDialog({
  api,
  spkId,
  step,
  onDone,
  onReload,
  onClose,
}: {
  api: Pick<StepsApi, 'assignees' | 'assign'>;
  spkId: number;
  step: SpkDetailStep;
  onDone: () => void;
  onReload: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const userId = useId();
  const reasonId = useId();
  const selectRef = useRef<HTMLSelectElement>(null);
  const [list, setList] = useState<StepAssignees | null>(null);
  const [picked, setPicked] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // NFR-01: a retry of the same assign sends the same key.
  const attempt = useRef<{ body: string; key: string } | null>(null);

  useEffect(() => {
    let current = true;
    void api.assignees(spkId, step.id).then((outcome) => {
      if (!current) return;
      if (outcome.ok) setList(outcome.data);
      else setError(outcome.message);
    });
    return () => {
      current = false;
    };
  }, [api, spkId, step.id]);
  useEffect(() => selectRef.current?.focus(), [list]);

  const held = list ? list.assignee : null;
  const verb = (list ? held : step.assignee) ? 'Reassign' : 'Assign';

  const save = async () => {
    if (!list || picked === '') return;
    const text = reason.trim();
    if (held && text === '') {
      setError(REASON_NEEDED);
      return;
    }
    const body: StepAssignRequest = {
      userId: Number(picked),
      expectedAssigneeId: held?.id ?? null,
      ...(text ? { reason: text } : {}),
    };
    const signature = JSON.stringify(body);
    if (attempt.current?.body !== signature)
      attempt.current = { body: signature, key: newIdempotencyKey() };
    setBusy(true);
    const outcome = await api.assign(spkId, step.id, body, attempt.current.key);
    setBusy(false);
    if (outcome.ok) {
      onDone();
      return;
    }
    setError(outcome.message);
    if (outcome.status === 409) onReload();
  };

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <h3 id={titleId}>{`${verb} step ${step.sequenceNo} ${step.name}`}</h3>
        <div className="field">
          <label htmlFor={userId}>Assign to</label>
          <select
            id={userId}
            ref={selectRef}
            className="input"
            value={picked}
            disabled={!list}
            onChange={(e) => {
              setPicked(e.target.value);
              setError(null);
            }}
          >
            <option value="" />
            {list?.users.map((user) => (
              <option key={user.id} value={user.id}>
                {personText(user)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={reasonId}>Reason (needed to reassign)</label>
          <textarea
            id={reasonId}
            className="input"
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setError(null);
            }}
          />
          <span className="small muted">The user is notified.</span>
        </div>
        <Refusal message={error} />
        <div className="bar">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={busy || !list || picked === ''}
            onClick={() => void save()}
          >
            Assign
          </Button>
        </div>
      </div>
    </div>
  );
}
