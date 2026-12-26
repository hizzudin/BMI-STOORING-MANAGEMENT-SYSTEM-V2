'use client';

import {
  formatDateTimeWib,
  formatKm,
  formatRupiah,
  type SpkDetail as Detail,
  type SpkDetailApproval,
} from '@bmi/shared';
import { useEffect, useState } from 'react';
import type { SpksApi } from '../../lib/spks-api';
import type { StepsApi } from '../../lib/steps-api';
import { StatusPill } from '../kit/StatusPill';
import { Tabs } from '../kit/Tabs';
import { PageHead } from '../shell/AppShell';
import { Button } from '../kit/Button';
import { ApprovalBlock, approvalOf } from './ApprovalBlock';
import { CompletionCard } from './CompletionCard';
import { AssignStepDialog } from './AssignStepDialog';
import { ApproverCancelDialog } from './CancelSpkDialog';
import {
  correctionText,
  personText,
  PRIORITY_TONES,
  STATUS_TONES,
  statusText,
  timeEventText,
  workflowEventText,
} from './spk-format';
import { SpkRejected } from './SpkRejected';
import { logOf } from './step-card-times';
import { StepCard, StepTracker } from './StepTracker';
import { CorrectStepTimeDialog } from './CorrectStepTimeDialog';
import { isLinearWorkflow, SpkWorkflowOverview } from './composer/SpkWorkflowOverview';

const CRUMB = 'Surat Perintah Kerja';

/** The History tab's What column for one row of spk_approvals. */
function whatOf(row: SpkDetailApproval): string {
  const stage = row.stage.toLowerCase();
  const what =
    row.action === 'Submit'
      ? row.stage === 'Creation'
        ? 'Submitted for approval'
        : `Submitted ${stage}`
      : row.action === 'Approve'
        ? `Approved ${stage}`
        : row.action === 'Reject'
          ? `Rejected ${stage}`
          : row.action === 'Cancel'
            ? 'Cancelled the SPK'
            : 'Requested completion approval';
  return row.note ? `${what}: ${row.note}` : what;
}

/**
 * SPKDetail read only (REQ-SPK-011, DEC-127): header, subline, the Steps tab (tracker, step cards,
 * context and approvals) and the History tab. What later tasks build is not shown.
 */
export function SpkDetail({
  api,
  steps: stepsApi,
  id,
  navigate,
  now = new Date(),
}: {
  api: SpksApi;
  /** TASK-204: the time correction of the System Admin (REQ-ENG-014); TASK-206 Assign (DEC-156). */
  steps?: Pick<StepsApi, 'correctTime'> & Partial<Pick<StepsApi, 'assignees' | 'assign'>>;
  id: number;
  navigate: (path: string) => void;
  /** TASK-211: the clock the card lines compare their WIB day with; the browser's by default. */
  now?: Date;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [assigning, setAssigning] = useState<number | null>(null);
  // T15: a cancel reloads the detail so the status and the History row come from the server.
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    let current = true;
    void api.getDetail(id).then((outcome) => {
      if (!current) return;
      if (outcome.ok) setDetail(outcome.data.detail);
      else setError(outcome.message);
    });
    return () => {
      current = false;
    };
  }, [api, id, loads]);

  if (!detail) {
    return (
      <>
        <PageHead crumb={CRUMB} title="SPK" />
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

  // DEC-129: while Rejected, SPKDetail is SPKRejected (the Rejected tab and the notice open it).
  if (detail.spk.status === 'Rejected') {
    return <SpkRejected api={api} detail={detail} navigate={navigate} />;
  }

  const { spk, vehicle, createdBy, steps, approvals, costs, timeEvents, workflow } = detail;
  const approved = approvalOf(approvals, 'Creation');
  // TASK-204 (DEC-152): the approval rows and the step time log with its corrections, newest first.
  const history = [
    ...approvals.map((row) => ({ at: row.actedAt, who: personText(row.by), what: whatOf(row) })),
    ...timeEvents.flatMap((event) => [
      {
        at: event.at,
        who: event.actor ? personText(event.actor) : 'System',
        // DEC-155 [15]: "Self-verified" reads the step's self_verified (one Verify per step).
        what: timeEventText(
          event,
          steps.some((step) => step.id === event.stepId && step.selfVerified),
        ),
      },
      ...event.corrections.map((correction) => ({
        at: correction.correctedAt,
        who: personText(correction.by),
        what: correctionText(event, correction),
      })),
    ]),
    ...workflow.events.map((event) => ({
      at: event.at,
      who: event.actor ? personText(event.actor) : 'System',
      what: workflowEventText(event),
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const assignApi =
    stepsApi?.assignees && stepsApi.assign
      ? { assignees: stepsApi.assignees, assign: stepsApi.assign }
      : null;
  const assigned = steps.find((step) => step.id === assigning) ?? null;
  const correctable = Boolean(stepsApi) && timeEvents.some((event) => event.correctable);
  // ui.md 7.4 SPKDetailVerify: while Pending_Verification the cards read who submitted or verified,
  // with no tracker and no Context card (TASK-205, DEC-154).
  const verifying = spk.status === 'Pending_Verification';

  return (
    <>
      <PageHead
        crumb={`${CRUMB} / ${spk.spkNumber}`}
        title={spk.title}
        status={
          <>
            <StatusPill tone={STATUS_TONES[spk.status]}>{statusText(spk.status)}</StatusPill>
            <StatusPill tone={PRIORITY_TONES[spk.priority]}>{spk.priority}</StatusPill>
          </>
        }
        actions={
          <>
            {/* TASK-212 (DEC-171): every spk.view holder opens the one-page SPK document. */}
            <a className="btn" href={`/spk/${spk.id}/document`}>
              SPK document
            </a>
            {spk.allowedActions.includes('approverCancel') && (
              <Button variant="danger" onClick={() => setCancelling(true)}>
                Cancel SPK
              </Button>
            )}
          </>
        }
      />
      <p className="muted subline">
        <a className="nowrap" href={`/vehicles/${vehicle.id}`}>
          {vehicle.licensePlate}
        </a>{' '}
        · {vehicle.className} · {formatKm(vehicle.currentOdometer)} · created by{' '}
        {personText(createdBy)}
        {approved && <> · approved by {personText(approved.by)}</>}
      </p>
      <Tabs
        tabs={[
          {
            key: 'steps',
            label: 'Steps',
            content: (
              <>
                {steps.length > 0 &&
                  (verifying ? (
                    !isLinearWorkflow(steps, workflow) && (
                      <SpkWorkflowOverview
                        detail={{ spk, steps, workflow }}
                        api={api}
                        onDecided={() => setLoads((count) => count + 1)}
                      />
                    )
                  ) : isLinearWorkflow(steps, workflow) ? (
                    <StepTracker steps={steps} />
                  ) : (
                    <SpkWorkflowOverview
                      detail={{ spk, steps, workflow }}
                      api={api}
                      onDecided={() => setLoads((count) => count + 1)}
                    />
                  ))}
                <div className="grid g2 spk-body">
                  <div>
                    {steps.map((step, index) => (
                      <StepCard
                        key={step.id}
                        step={step}
                        spkId={spk.id}
                        variant={verifying ? 'verify' : 'detail'}
                        log={logOf(timeEvents, step.id)}
                        previousName={
                          index === 0
                            ? null
                            : steps[index - 1]?.title?.trim() || steps[index - 1]?.name || null
                        }
                        now={now}
                        {...(assignApi ? { onAssign: () => setAssigning(step.id) } : {})}
                      />
                    ))}
                    {steps.length === 0 && <p className="muted">No steps yet.</p>}
                  </div>
                  <div className="spk-side">
                    {!verifying && (
                      <div className="card">
                        <h2>Context</h2>
                        <div className="kv-row">
                          <span className="grow">Odometer</span>
                          <b>{formatKm(vehicle.currentOdometer)}</b>
                        </div>
                        <div className="kv-row">
                          <span className="grow">Cost so far</span>
                          <b>{formatRupiah(costs.total)}</b>
                        </div>
                      </div>
                    )}
                    {verifying && (
                      <CompletionCard
                        detail={detail}
                        api={api}
                        navigate={navigate}
                        onReload={() => setLoads((count) => count + 1)}
                      />
                    )}
                    <ApprovalBlock approvals={approvals} />
                  </div>
                </div>
                {correctable && (
                  <div className="bar bar-start">
                    <Button variant="ghost" onClick={() => setCorrecting(true)}>
                      Correct time
                    </Button>
                  </div>
                )}
              </>
            ),
          },
          {
            key: 'history',
            label: 'History',
            content: (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Who</th>
                      <th>What</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((row, index) => (
                      <tr key={index}>
                        <td className="nowrap">{formatDateTimeWib(new Date(row.at))}</td>
                        <td>{row.who}</td>
                        <td>{row.what}</td>
                      </tr>
                    ))}
                    {history.length === 0 && (
                      <tr>
                        <td colSpan={3} className="muted">
                          Nothing has happened yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            ),
          },
        ]}
      />
      {correcting && stepsApi && (
        <CorrectStepTimeDialog
          events={timeEvents}
          send={(stepId, body, key) => stepsApi.correctTime(spk.id, stepId, body, key)}
          onClose={() => setCorrecting(false)}
          onSaved={() => {
            setCorrecting(false);
            setLoads((count) => count + 1);
          }}
        />
      )}
      {assigned && assignApi && (
        <AssignStepDialog
          api={assignApi}
          spkId={spk.id}
          step={assigned}
          onClose={() => setAssigning(null)}
          onReload={() => setLoads((count) => count + 1)}
          onDone={() => {
            setAssigning(null);
            setLoads((count) => count + 1);
          }}
        />
      )}
      {cancelling && (
        <ApproverCancelDialog
          api={api}
          spk={spk}
          onClose={() => setCancelling(false)}
          onCancelled={() => {
            setCancelling(false);
            setLoads((count) => count + 1);
          }}
        />
      )}
    </>
  );
}
