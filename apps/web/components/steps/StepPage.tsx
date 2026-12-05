'use client';

import { formatTimeWib, PAUSE_REASON_LABELS, type StepWorkspace } from '@bmi/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { newIdempotencyKey, stepsApi, type StepsApi } from '../../lib/steps-api';
import { BusyButton, Button } from '../kit/Button';
import { Icon } from '../kit/Icon';
import { Refusal } from '../kit/SidePanel';
import { StatusPill } from '../kit/StatusPill';
import { PageHead } from '../shell/AppShell';
import { personText, roleText, STEP_TONES, statusText } from '../spk/spk-format';
import { PauseStepDialog } from './PauseStepDialog';
import { StartEarlierPanel } from './StartEarlierPanel';

const time = (iso: string) => formatTimeWib(new Date(iso));

type Outcome = { ok: true; data: { workspace: StepWorkspace } } | { ok: false; message: string };

/**
 * DEC-152, specs/design.md 5.28: the shared step page. The head and the time bar of the step
 * artboards (C-19 to C-22); every button comes from the step's `allowedActions` (DEC-93). Each module
 * task puts its form here later, and TASK-211 the full banner.
 */
export function StepPage({
  api,
  spkId,
  stepId,
  navigate,
}: {
  api: StepsApi;
  spkId: number;
  stepId: number;
  navigate: (path: string) => void;
}) {
  const [workspace, setWorkspaceState] = useState<StepWorkspace | null>(null);
  // Review: the server's clock against the browser's, taken at every response, so a page left
  // open counts "I started earlier" from the server time now, never from the page load.
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const setWorkspace = (next: StepWorkspace) => {
    setClockOffsetMs(Date.parse(next.serverNow) - Date.now());
    setWorkspaceState(next);
  };
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'pause' | 'earlier' | null>(null);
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
    void api.getWorkspace(spkId, stepId).then((outcome) => {
      if (!current) return;
      if (outcome.ok) setWorkspace(outcome.data.workspace);
      else setError(outcome.message);
    });
    return () => {
      current = false;
    };
  }, [api, spkId, stepId]);

  /** Shows the step the action returns, or its refusal; the next action takes a new key. */
  const apply = (action: string, outcome: Outcome): string | null => {
    if (!outcome.ok) return outcome.message;
    keys.current.delete(action);
    setWorkspace(outcome.data.workspace);
    setDialog(null);
    return null;
  };

  if (!workspace) {
    return (
      <>
        <PageHead title="Step" />
        {error ? (
          <p className="refusal" role="alert">
            {error}
          </p>
        ) : (
          <p className="muted">Loading…</p>
        )}
      </>
    );
  }

  const { spk, step, allowedActions } = workspace;
  const can = (action: (typeof allowedActions)[number]) => allowedActions.includes(action);
  const executors = [...step.executorRoles.map(roleText), 'System Admin'];
  const readOnlyFor =
    step.assignee && !allowedActions.some((action) => action !== 'correctTime')
      ? step.assignee
      : null;

  const start = async () =>
    setError(apply('start', (await api.start(spkId, stepId, {}, keyOf('start'))) as Outcome));
  const resume = async () =>
    setError(apply('resume', (await api.resume(spkId, stepId, {}, keyOf('resume'))) as Outcome));
  const submit = async () => {
    const outcome = await api.submit(spkId, stepId, { fileIds: [] }, keyOf('submit'));
    if (outcome.ok) navigate(`/spk/${spkId}`);
    else setError(outcome.message);
  };

  return (
    <>
      {step.paused && (
        <div className="note warn step-paused" role="status">
          <Icon name="pause" />
          <div>
            <b>Paused {time(step.paused.at)}</b> · {PAUSE_REASON_LABELS[step.paused.reason]}. The
            form is read only.
          </div>
        </div>
      )}
      <PageHead
        crumb={`${spk.spkNumber} · ${spk.licensePlate} · Step ${step.sequenceNo} of ${step.stepCount}`}
        title={step.name}
        status={<StatusPill tone={STEP_TONES[step.status]}>{statusText(step.status)}</StatusPill>}
      />
      <p className="muted subline">
        Executor: {executors.join(' or ')}
        {step.tracksWorkTime && ' · the work time runs only between Start and Submit'}
      </p>
      {readOnlyFor && <p className="muted">Assigned to {personText(readOnlyFor)}. Read only.</p>}
      {step.tracksWorkTime && step.status === 'Open' && step.attemptStart && (
        <p className="small muted">Waiting to start since {time(step.attemptStart)}</p>
      )}
      {step.tracksWorkTime && step.status === 'In_Progress' && step.startedAt && (
        <p className="small muted">
          Started {time(step.startedAt)}
          {step.startEntered && ' (entered)'}
        </p>
      )}
      {(can('start') || can('startEarlier')) && (
        <div className="bar bar-start">
          {can('start') && (
            <BusyButton onClick={start}>
              <Icon name="play" />
              Start work
            </BusyButton>
          )}
          {can('startEarlier') && (
            <Button onClick={() => setDialog('earlier')}>I started earlier</Button>
          )}
        </div>
      )}
      <Refusal message={dialog ? null : error} />
      {(can('pause') || can('resume') || can('submit')) && (
        <div className="bar">
          <span className="grow" />
          {can('pause') && (
            <Button onClick={() => setDialog('pause')}>
              <Icon name="pause" />
              Pause
            </Button>
          )}
          {can('resume') && (
            <BusyButton variant="secondary" onClick={resume}>
              <Icon name="play" />
              Resume
            </BusyButton>
          )}
          {can('submit') && <BusyButton onClick={submit}>Submit step</BusyButton>}
        </div>
      )}
      {dialog === 'pause' && (
        <PauseStepDialog
          onClose={() => setDialog(null)}
          send={async (body) =>
            apply('pause', (await api.pause(spkId, stepId, body, keyOf('pause'))) as Outcome)
          }
        />
      )}
      {dialog === 'earlier' && (
        <StartEarlierPanel
          clockOffsetMs={clockOffsetMs}
          attemptStart={step.attemptStart}
          onClose={() => setDialog(null)}
          send={async (body) =>
            apply(
              'startEarlier',
              (await api.startEarlier(spkId, stepId, body, keyOf('startEarlier'))) as Outcome,
            )
          }
        />
      )}
    </>
  );
}

/** The step page wired to the API of the browser. */
export function StepPageRoute({ spkId, stepId }: { spkId: number; stepId: number }) {
  const router = useRouter();
  const api = useMemo(() => stepsApi(), []);
  const navigate = useMemo(() => (path: string) => router.push(path), [router]);
  return <StepPage api={api} spkId={spkId} stepId={stepId} navigate={navigate} />;
}
