'use client';

import {
  formatTimeWib,
  PAUSE_REASON_LABELS,
  type StepVerification,
  type StoredFile,
} from '@bmi/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { newIdempotencyKey, stepsApi, type StepsApi } from '../../lib/steps-api';
import { PhotoViewer } from '../files/PhotoViewer';
import { Button } from '../kit/Button';
import { Icon } from '../kit/Icon';
import { Refusal } from '../kit/SidePanel';
import { StatusPill } from '../kit/StatusPill';
import { PageHead } from '../shell/AppShell';
import { slotText, STEP_TONES, statusText } from '../spk/spk-format';

const NOTE_NEEDED = 'Write a note to return the step.';
const CONFLICT = 409;

/** A duration as HH:MM:SS; hours may pass 24. */
function clock(seconds: number): string {
  const part = (value: number) => String(value).padStart(2, '0');
  return `${part(Math.floor(seconds / 3600))}:${part(Math.floor(seconds / 60) % 60)}:${part(seconds % 60)}`;
}

/** C-29: a file shows its thumbnail only when Ready; otherwise its state, and it does not open. */
function Thumb({ file, onOpen }: { file: StoredFile; onOpen: () => void }) {
  const name = file.originalName ?? `File ${file.id}`;
  const ready = file.status === 'Ready' && Boolean(file.fileUrl ?? file.thumbnailUrl);
  const state = file.status === 'Ready' ? 'ok' : file.status === 'Rejected' ? 'bad' : 'run';
  return (
    <li>
      <button
        type="button"
        className="thumb"
        aria-label={ready ? name : `${name}, ${file.status}`}
        disabled={!ready}
        onClick={onOpen}
      >
        {ready && file.thumbnailUrl ? (
          <img src={file.thumbnailUrl} alt="" />
        ) : (
          <Icon name={file.profile === 'PDF' ? 'documents' : 'camera'} />
        )}
        <span className={`st ${state}`} aria-hidden="true">
          {file.status === 'Ready' && <Icon name="check" size={12} />}
          {file.status === 'Rejected' && <Icon name="close" size={12} />}
        </span>
      </button>
    </li>
  );
}

type Outcome = { ok: true } | { ok: false; status?: number; message: string };

/**
 * StepVerify (TASK-205, specs/design.md 5.29, REQ-ENG-005, REQ-ENG-010): the submitted step read only,
 * its times and its files by slot, then Verify or Return to executor from `allowedActions` (DEC-93).
 * Open trail on map waits for the Mobilisasi task (DEC-154).
 */
export function StepVerify({
  api,
  spkId,
  stepId,
  focusNote,
  navigate,
}: {
  api: Pick<StepsApi, 'getVerification' | 'verify' | 'returnStep'>;
  spkId: number;
  stepId: number;
  focusNote: boolean;
  navigate: (path: string) => void;
}) {
  const [verification, setVerification] = useState<StepVerification | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loads, setLoads] = useState(0);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const noteId = useId();
  // NFR-01: a retry of the same action sends the same key.
  const keys = useRef(new Map<string, string>());
  const keyOf = (action: string) => {
    const known = keys.current.get(action);
    if (known) return known;
    const made = newIdempotencyKey();
    keys.current.set(action, made);
    return made;
  };

  useEffect(() => {
    let current = true;
    void api.getVerification(spkId, stepId).then((outcome) => {
      if (!current) return;
      if (outcome.ok) setVerification(outcome.data.verification);
      else setLoadError(outcome.message);
    });
    return () => {
      current = false;
    };
  }, [api, spkId, stepId, loads]);

  // Return on SPKDetail opens here with the note focused (?focus=note).
  const loaded = verification !== null;
  useEffect(() => {
    if (loaded && focusNote) noteRef.current?.focus();
  }, [loaded, focusNote]);

  const files = useMemo(
    () =>
      (verification?.slots ?? []).flatMap((group) =>
        group.files.map((file) => ({ file, slot: slotText(group.slot) })),
      ),
    [verification],
  );

  if (!verification) {
    return (
      <>
        <PageHead title="Verify step" />
        {loadError ? (
          <p className="refusal" role="alert">
            {loadError}
          </p>
        ) : (
          <p className="muted">Loading…</p>
        )}
      </>
    );
  }

  const { spk, step, submitted, times, allowedActions, verifyRefusal } = verification;
  const can = (action: (typeof allowedActions)[number]) => allowedActions.includes(action);
  const deciding = can('verify') || can('return') || verifyRefusal !== null;

  /** Back to the SPK on success; a refusal shows its sentence, and a 409 reloads the step. */
  const decide = async (action: 'verify' | 'return', send: () => Promise<Outcome>) => {
    setBusy(true);
    setRefusal(null);
    const outcome = await send();
    setBusy(false);
    if (outcome.ok) {
      navigate(`/spk/${spkId}`);
      return;
    }
    // NFR-01: a lost response (status 0) is retried with the same key; a refusal takes a new one.
    if (outcome.status !== 0) keys.current.delete(action);
    setRefusal(outcome.message);
    if (outcome.status === CONFLICT) setLoads((count) => count + 1);
  };
  const verify = () => {
    const text = note.trim();
    return decide('verify', () =>
      api.verify(spkId, stepId, text ? { note: text } : {}, keyOf('verify')),
    );
  };
  const returnStep = async () => {
    const text = note.trim();
    if (!text) {
      setNoteError(NOTE_NEEDED);
      noteRef.current?.focus();
      return;
    }
    await decide('return', () => api.returnStep(spkId, stepId, { note: text }, keyOf('return')));
  };

  return (
    <>
      <PageHead
        crumb={`${spk.spkNumber} · Step ${step.sequenceNo} of ${step.stepCount}`}
        title={`Verify ${step.name}`}
        status={<StatusPill tone={STEP_TONES[step.status]}>{statusText(step.status)}</StatusPill>}
      />
      <Refusal message={refusal} />
      <div className="grid g2 verify-body">
        <div className="card white">
          <h2>
            <span className="circle-ic">
              <Icon name="eye" />
            </span>
            {submitted
              ? `Submitted by ${submitted.by.name} · ${formatTimeWib(new Date(submitted.at))}`
              : 'Not submitted'}
          </h2>
          {submitted?.onBehalfOf && <p className="small muted">For {submitted.onBehalfOf}</p>}
          {times && (
            <>
              {times.attemptNo > 1 && <p className="small muted">{`Attempt ${times.attemptNo}`}</p>}
              <div className="kv-row">
                <Icon name="clock" />
                <span className="grow">Working time</span>
                <b>{clock(times.workedSeconds)}</b>
              </div>
              <div className="kv-row">
                <Icon name="pause" />
                <span className="grow">Paused</span>
                <b>
                  {[
                    clock(times.pausedSeconds),
                    times.pauseReasons.map((reason) => PAUSE_REASON_LABELS[reason]).join(', '),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </b>
              </div>
              {times.attemptNo > 1 && (
                <>
                  <div className="kv-row">
                    <span className="grow">Total working time</span>
                    <b>{clock(times.totalWorkedSeconds)}</b>
                  </div>
                  <div className="kv-row">
                    <span className="grow">Total paused</span>
                    <b>{clock(times.totalPausedSeconds)}</b>
                  </div>
                </>
              )}
            </>
          )}
          <div className="verify-files">
            {files.length === 0 && <p className="muted">No photos or invoices.</p>}
            {verification.slots
              .filter((group) => group.files.length > 0)
              .map((group) => (
                <div key={group.slot}>
                  <div className="small muted">{slotText(group.slot)}</div>
                  <ul className="thumbs" aria-label={`${slotText(group.slot)} files`}>
                    {group.files.map((file) => (
                      <Thumb
                        key={file.id}
                        file={file}
                        onOpen={() =>
                          setViewing(files.findIndex((item) => item.file.id === file.id))
                        }
                      />
                    ))}
                  </ul>
                </div>
              ))}
          </div>
        </div>
        {deciding && (
          <div className="card">
            <h2>
              <span className="circle-ic">
                <Icon name="check" />
              </span>
              Decision
            </h2>
            <div className="field">
              <label htmlFor={noteId}>Note (required to return)</label>
              <textarea
                id={noteId}
                ref={noteRef}
                className="input"
                rows={3}
                maxLength={500}
                value={note}
                aria-invalid={noteError ? true : undefined}
                onChange={(event) => {
                  setNote(event.target.value);
                  setNoteError(null);
                }}
              />
              {noteError && (
                <p className="refusal" role="alert">
                  {noteError}
                </p>
              )}
            </div>
            <div className="bar">
              {can('return') && (
                <Button variant="danger" disabled={busy} onClick={() => void returnStep()}>
                  Return to executor
                </Button>
              )}
              {(can('verify') || verifyRefusal) && (
                <Button
                  variant="primary"
                  disabled={busy || !can('verify')}
                  onClick={() => void verify()}
                >
                  Verify
                </Button>
              )}
            </div>
            {!can('verify') && verifyRefusal && <p className="small muted">{verifyRefusal}</p>}
          </div>
        )}
      </div>
      {viewing !== null && files[viewing] && (
        <PhotoViewer
          files={files.map((item) => item.file)}
          start={viewing}
          context={{ step: step.name, slot: files[viewing].slot }}
          slotOf={(file) => files.find((item) => item.file.id === file.id)?.slot ?? ''}
          onClose={() => setViewing(null)}
        />
      )}
    </>
  );
}

/** StepVerify wired to the API of the browser. */
export function StepVerifyRoute({
  spkId,
  stepId,
  focusNote,
}: {
  spkId: number;
  stepId: number;
  focusNote: boolean;
}) {
  const router = useRouter();
  const api = useMemo(() => stepsApi(), []);
  const navigate = useMemo(() => (path: string) => router.push(path), [router]);
  return (
    <StepVerify api={api} spkId={spkId} stepId={stepId} focusNote={focusNote} navigate={navigate} />
  );
}
