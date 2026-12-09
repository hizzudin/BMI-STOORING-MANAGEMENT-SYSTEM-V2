'use client';

import {
  formatDateTimeWib,
  formatTimeWib,
  PAUSE_REASON_LABELS,
  type StepWorkspace,
} from '@bmi/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { newIdempotencyKey, stepsApi, type StepsApi } from '../../lib/steps-api';
import { BusyButton, Button } from '../kit/Button';
import { Icon } from '../kit/Icon';
import { ModuleIcon } from '../kit/ModuleIcon';
import { Refusal } from '../kit/SidePanel';
import { StatusPill } from '../kit/StatusPill';
import { PageHead } from '../shell/AppShell';
import { personText, roleText } from '../spk/spk-format';
import { PauseStepDialog } from './PauseStepDialog';
import { ReleaseStepDialog } from './ReleaseStepDialog';
import { StartEarlierPanel } from './StartEarlierPanel';
import { StepBanner } from './StepBanner';

const time = (iso: string) => formatTimeWib(new Date(iso));

type Outcome = { ok: true; data: { workspace: StepWorkspace } } | { ok: false; message: string };

/**
 * DEC-152, specs/design.md 5.28: the shared step page. The head and the time bar of the step
 * artboards (C-19 to C-22); every button comes from the step's `allowedActions` (DEC-93). Each module
 * task puts its form here later, and TASK-211 the full banner. TASK-205 (DEC-154): a Locked step
 * shows StepLocked, a returned step the StepReturned note and "Submit step again". TASK-206
 * (DEC-156): Release step with a reason, then back to the SPK.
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
  const [dialog, setDialog] = useState<'pause' | 'earlier' | 'release' | null>(null);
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
  if (step.status === 'Locked') return <StepLocked spk={spk} step={step} />;
  const can = (action: (typeof allowedActions)[number]) => allowedActions.includes(action);
  const executors = [...step.executorRoles.map(roleText), 'System Admin'];
  const readOnlyFor =
    step.assignee &&
    !allowedActions.some((action) => action !== 'correctTime' && action !== 'assign')
      ? step.assignee
      : null;

  // ReleaseStep artboard: Release step ends the time bar; with no time bar, the action bar.
  const timeBar = can('start') || can('startEarlier');
  const releaseButton = can('release') && (
    <Button variant="ghost" onClick={() => setDialog('release')}>
      Release step
    </Button>
  );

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
      {step.returned && (
        <div className="note bad step-returned" role="status">
          <Icon name="close" />
          <div>{`Returned by ${step.returned.by.name} · ${formatDateTimeWib(new Date(step.returned.at))}: ${step.returned.note}`}</div>
        </div>
      )}
      {step.paused && (
        <div className="note warn step-paused" role="status">
          <Icon name="pause" />
          <div>
            <b>Paused {time(step.paused.at)}</b> · {PAUSE_REASON_LABELS[step.paused.reason]}. The
            form is read only.
          </div>
        </div>
      )}
      <StepBanner
        spkNumber={spk.spkNumber}
        licensePlate={spk.licensePlate}
        sequenceNo={step.sequenceNo}
        stepCount={step.stepCount}
        moduleName={step.name}
        status={step.status}
        returned={step.returned !== null}
        moduleIcon={step.icon}
        hint={
          <>
            Executor: {executors.join(' or ')}
            {step.tracksWorkTime && ' · the work time runs only between Start and Submit'}
          </>
        }
      />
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
      {timeBar && (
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
          {releaseButton && (
            <>
              <span className="grow" />
              {releaseButton}
            </>
          )}
        </div>
      )}
      <Refusal message={dialog ? null : error} />
      {(can('pause') || can('resume') || can('submit') || (can('release') && !timeBar)) && (
        <div className="bar">
          <span className="grow" />
          {!timeBar && releaseButton}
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
          {can('submit') && (
            <BusyButton onClick={submit}>
              {step.returned ? 'Submit step again' : 'Submit step'}
            </BusyButton>
          )}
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
      {dialog === 'release' && (
        <ReleaseStepDialog
          onClose={() => setDialog(null)}
          send={async (body) => {
            const outcome = await api.release(spkId, stepId, body, keyOf('release'));
            if (!outcome.ok) return outcome.message;
            navigate(`/spk/${spkId}`);
            return null;
          }}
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

/**
 * StepLocked (DEC-154): what the step waits for, the lock note, and who executes and verifies it.
 * The module's "Work to do" waits for its module task.
 */
function StepLocked({
  spk,
  step,
}: {
  spk: StepWorkspace['spk'];
  step: StepWorkspace['step'];
}) {
  const waits = step.previous ? `step ${step.previous.sequenceNo} ${step.previous.name}` : null;
  return (
    <>
      <StepBanner
        spkNumber={spk.spkNumber}
        licensePlate={spk.licensePlate}
        sequenceNo={step.sequenceNo}
        stepCount={step.stepCount}
        moduleName={step.name}
        status={step.status}
        returned={false}
        moduleIcon={step.icon}
        actions={
          <a className="btn btn-secondary" href={`/spk/${spk.id}`}>
            Back to SPK
          </a>
        }
      />
      <div className="stepcard locked step-locked-card">
        <span className="num">{step.sequenceNo}</span>
        <ModuleIcon icon={step.icon} />
        <div className="grow">
          <b>{step.name}</b>
          <div className="small muted">
            {waits ? `Waits for ${waits} to be submitted` : 'Waits for the SPK approval'}
          </div>
        </div>
        <StatusPill tone="neutral">Locked</StatusPill>
      </div>
      <div className="note step-locked">
        <Icon name="lock" />
        <div>
          {waits
            ? `This step opens when ${waits} is submitted. You get a notification.`
            : 'This step opens when the SPK is approved. You get a notification.'}
        </div>
      </div>
      <div className="grid g2 step-locked-body">
        <div className="card">
          <h2>Executor and verifier</h2>
          <div className="kv-row">
            <span className="grow">Executed by</span>
            <b>{step.executorRoles.map(roleText).join(' or ')}</b>
          </div>
          <div className="kv-row">
            <span className="grow">Verified by</span>
            <b>{roleText(step.verifierRole)}</b>
          </div>
        </div>
      </div>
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
