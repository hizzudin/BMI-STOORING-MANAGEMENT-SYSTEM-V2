'use client';

import type { StepReleaseRequest } from '@bmi/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../kit/Button';
import { Refusal } from '../kit/SidePanel';

const REASON_NEEDED = 'Write a reason to release the step.';

/**
 * DEC-156, the ReleaseStep artboard: the holder or the System Admin releases the step with a
 * reason; the draft and the time log stay with the step (DEC-59). The scrim, Escape and Cancel
 * close it unchanged (C-14).
 */
export function ReleaseStepDialog({
  send,
  onClose,
}: {
  send: (body: StepReleaseRequest) => Promise<string | null>;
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
    const text = reason.trim();
    if (text === '') {
      setError(REASON_NEEDED);
      return;
    }
    setBusy(true);
    const refusal = await send({ reason: text });
    setBusy(false);
    setError(refusal);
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
        <h3 id={titleId}>Release this step?</h3>
        <p className="muted">The step becomes unassigned and your draft stays on it.</p>
        <div className="field">
          <label htmlFor={reasonId}>Reason</label>
          <textarea
            id={reasonId}
            ref={reasonRef}
            className="input"
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setError(null);
            }}
          />
        </div>
        <Refusal message={error} />
        <div className="bar">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={busy} onClick={() => void confirm()}>
            Release step
          </Button>
        </div>
      </div>
    </div>
  );
}
