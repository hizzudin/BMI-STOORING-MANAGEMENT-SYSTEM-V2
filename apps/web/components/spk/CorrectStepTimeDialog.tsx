'use client';

import {
  formatDateTimeWib,
  formatTimeWib,
  type StepTimeCorrectionRequest,
  type StepTimeEventView,
} from '@bmi/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { newIdempotencyKey } from '../../lib/steps-api';
import { Button } from '../kit/Button';
import { Refusal } from '../kit/SidePanel';

type Send = (
  stepId: number,
  body: StepTimeCorrectionRequest,
  key: string,
) => Promise<{ ok: true } | { ok: false; message: string }>;

const WIB_TIME = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/;

/** "2026-11-04 09:05:00" (WIB) as ISO 8601 with its offset, or null (DEC-153 review 18). */
export function wibTimeToIso(value: string): string | null {
  const match = WIB_TIME.exec(value.trim());
  if (!match) return null;
  const iso = `${match[1]}T${match[2]}+07:00`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

const eventLabel = (event: StepTimeEventView) =>
  `Step ${event.sequenceNo} ${event.stepName} · ${event.event} ${formatTimeWib(new Date(event.at))} (attempt ${event.attemptNo})`;

/**
 * REQ-ENG-014, DEC-152, the CorrectStepTime artboard: the System Admin picks one recorded event,
 * enters the new time in WIB and a reason. The original event is never changed (a correction row).
 */
export function CorrectStepTimeDialog({
  events,
  send,
  onClose,
  onSaved,
}: {
  events: StepTimeEventView[];
  send: Send;
  onClose: () => void;
  onSaved: () => void;
}) {
  const titleId = useId();
  const eventId = useId();
  const timeId = useId();
  const reasonId = useId();
  const selectRef = useRef<HTMLSelectElement>(null);
  const correctable = events.filter((event) => event.correctable);
  const [picked, setPicked] = useState<number | null>(correctable[0]?.id ?? null);
  const event = correctable.find((candidate) => candidate.id === picked) ?? null;
  const [time, setTime] = useState(event ? formatDateTimeWib(new Date(event.at)) : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // NFR-01: a retry of the same correction sends the same key.
  const attempt = useRef<{ body: string; key: string } | null>(null);
  useEffect(() => selectRef.current?.focus(), []);

  const newAt = wibTimeToIso(time);
  const save = async () => {
    if (!event || !newAt) return;
    const body = { eventId: event.id, newAt, reason: reason.trim() };
    const signature = JSON.stringify(body);
    if (attempt.current?.body !== signature)
      attempt.current = { body: signature, key: newIdempotencyKey() };
    setBusy(true);
    const outcome = await send(event.stepId, body, attempt.current.key);
    setBusy(false);
    if (outcome.ok) onSaved();
    else setError(outcome.message);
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
        <h3 id={titleId}>Correct step time</h3>
        <div className="field">
          <label htmlFor={eventId}>Event</label>
          <select
            id={eventId}
            ref={selectRef}
            className="input"
            value={picked ?? ''}
            onChange={(e) => {
              const id = Number(e.target.value);
              setPicked(id);
              const next = correctable.find((candidate) => candidate.id === id);
              if (next) setTime(formatDateTimeWib(new Date(next.at)));
              setError(null);
            }}
          >
            {correctable.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {eventLabel(candidate)}
              </option>
            ))}
          </select>
          <span className="small muted">
            Every recorded Start, Pause, Resume and Submit of the SPK's steps.
          </span>
        </div>
        <div className="field">
          <label htmlFor={timeId}>New time</label>
          <input
            id={timeId}
            className="input"
            value={time}
            onChange={(e) => {
              setTime(e.target.value);
              setError(null);
            }}
          />
          <span className="small muted">
            WIB, YYYY-MM-DD HH:MM:SS. Between the events before and after it, never in the future.
            The original time is kept.
          </span>
        </div>
        <div className="field">
          <label htmlFor={reasonId}>Reason</label>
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
        </div>
        <Refusal message={error} />
        <div className="bar">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={busy || !event || !newAt || reason.trim() === ''}
            onClick={() => void save()}
          >
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}
