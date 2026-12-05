'use client';

import {
  PAUSE_REASON_LABELS,
  USER_PAUSE_REASONS,
  type StepPauseRequest,
  type UserPauseReason,
} from '@bmi/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../kit/Button';
import { Refusal } from '../kit/SidePanel';

/**
 * C-21, the PauseStep artboard: "Why are you pausing?" with a reason, and a note that Other needs.
 * The scrim, Escape and Cancel close it unchanged (C-14).
 */
export function PauseStepDialog({
  send,
  onClose,
}: {
  send: (body: StepPauseRequest) => Promise<string | null>;
  onClose: () => void;
}) {
  const titleId = useId();
  const reasonId = useId();
  const noteId = useId();
  const reasonRef = useRef<HTMLSelectElement>(null);
  const [reason, setReason] = useState<UserPauseReason>('Waiting_Parts');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => reasonRef.current?.focus(), []);

  const needsNote = reason === 'Other' && note.trim() === '';
  const confirm = async () => {
    setBusy(true);
    const text = note.trim();
    const refusal = await send(text ? { reason, note: text } : { reason });
    setBusy(false);
    setError(refusal);
  };

  return (
    <div className="overlay" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(event) => event.key === 'Escape' && onClose()}
      >
        <h3 id={titleId}>Why are you pausing?</h3>
        <div className="field">
          <label htmlFor={reasonId}>Reason</label>
          <select
            id={reasonId}
            ref={reasonRef}
            className="input"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value as UserPauseReason);
              setError(null);
            }}
          >
            {USER_PAUSE_REASONS.map((value) => (
              <option key={value} value={value}>
                {PAUSE_REASON_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={noteId}>Note</label>
          <textarea
            id={noteId}
            className="input"
            rows={2}
            maxLength={500}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <span className="small muted">Needed for Other. The form is read only while paused.</span>
        </div>
        <Refusal message={error} />
        <div className="bar">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || needsNote} onClick={() => void confirm()}>
            Pause
          </Button>
        </div>
      </div>
    </div>
  );
}
