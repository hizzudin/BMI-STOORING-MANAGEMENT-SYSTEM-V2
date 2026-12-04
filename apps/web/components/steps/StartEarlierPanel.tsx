'use client';

import {
  START_EARLIER_LABELS,
  START_EARLIER_MINUTES,
  START_EARLIER_REASONS,
  type StartEarlierReason,
  type StepStartEarlierRequest,
} from '@bmi/shared';
import { useState } from 'react';
import { Button } from '../kit/Button';
import { Field, Panel, Refusal } from '../kit/SidePanel';

const optionLabel = (minutes: number) => (minutes < 60 ? `${minutes} min ago` : `${minutes / 60} h ago`);

/**
 * C-20, the StartEarlier artboard: Started 15 min, 30 min, 1 h or 2 h ago and Why. A choice before
 * the attempt start is disabled; the time counts back from the server's now, never the browser's.
 */
export function StartEarlierPanel({
  clockOffsetMs,
  attemptStart,
  send,
  onClose,
}: {
  /** Server time minus browser time at the last response; "now" is the server's now. */
  clockOffsetMs: number;
  attemptStart: string | null;
  send: (body: StepStartEarlierRequest) => Promise<string | null>;
  onClose: () => void;
}) {
  const serverNow = () => Date.now() + clockOffsetMs;
  const now = serverNow();
  const opened = attemptStart ? Date.parse(attemptStart) : Number.NEGATIVE_INFINITY;
  const allowed = (minutes: number) => now - minutes * 60_000 >= opened;
  const first = START_EARLIER_MINUTES.find(allowed) ?? null;
  const [minutes, setMinutes] = useState<number | null>(first);
  const [reason, setReason] = useState<StartEarlierReason>('Forgot_Start');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (minutes === null) return;
    setBusy(true);
    const startedAt = new Date(serverNow() - minutes * 60_000).toISOString();
    setError(await send({ startedAt, reason }));
    setBusy(false);
  };

  return (
    <Panel label="I started earlier" onClose={onClose} onSubmit={() => void confirm()}>
      <h3>I started earlier</h3>
      <Field label="Started">
        {(id) => (
          <>
            <select
              id={id}
              className="input"
              value={minutes ?? ''}
              onChange={(event) => setMinutes(Number(event.target.value))}
            >
              {START_EARLIER_MINUTES.map((value) => (
                <option key={value} value={value} disabled={!allowed(value)}>
                  {optionLabel(value)}
                </option>
              ))}
            </select>
            <span className="small muted">Never before the step opened.</span>
          </>
        )}
      </Field>
      <Field label="Why">
        {(id) => (
          <select
            id={id}
            className="input"
            value={reason}
            onChange={(event) => setReason(event.target.value as StartEarlierReason)}
          >
            {START_EARLIER_REASONS.map((value) => (
              <option key={value} value={value}>
                {START_EARLIER_LABELS[value]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Refusal message={error} />
      <div className="bar">
        <Button type="button" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={busy || minutes === null}>
          Start from that time
        </Button>
      </div>
    </Panel>
  );
}
