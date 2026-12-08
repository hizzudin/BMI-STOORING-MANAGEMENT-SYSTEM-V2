import { formatDateTimeWib, type ApprovalStage, type SpkDetailApproval } from '@bmi/shared';
import { StatusPill } from '../kit/StatusPill';
import { personText } from './spk-format';

/** The last approval of a stage, when there is one. */
export const approvalOf = (approvals: SpkDetailApproval[], stage: ApprovalStage) =>
  approvals.findLast((row) => row.stage === stage && row.action === 'Approve');

const lastCompletionEvent = (approvals: SpkDetailApproval[]) =>
  approvals.findLast(
    (row) =>
      row.stage === 'Completion' &&
      (row.action === 'Approve' || row.action === 'Reject' || row.action === 'Request_Completion'),
  ) ?? null;

const Stamp = ({ approval, completed }: { approval: SpkDetailApproval; completed: boolean }) => (
  <div className="stamp done">
    {completed ? 'Completed · ' : ''}
    {personText(approval.by)}
    <div className="small">{formatDateTimeWib(new Date(approval.actedAt))}</div>
    {approval.selfApproved && <div className="small">Self-approved</div>}
  </div>
);

/**
 * ui.md 7.5 ApprovalBlock: two lines (creation, completion): stamp, name, role, time, Self-approved.
 * DEC-167: the completion line also shows the waiting request (who and when) and the rejection with
 * its reason; the creation line is unchanged.
 */
export function ApprovalBlock({ approvals }: { approvals: SpkDetailApproval[] }) {
  const creation = approvalOf(approvals, 'Creation');
  const event = lastCompletionEvent(approvals);
  return (
    <div className="card approval-block">
      <h2>Approvals</h2>
      <div className="approval-line">
        <span className="small muted">Creation</span>
        {creation ? (
          <Stamp approval={creation} completed={false} />
        ) : (
          <div className="stamp">Not approved yet</div>
        )}
      </div>
      <div className="approval-line">
        <span className="small muted">Completion</span>
        {event?.action === 'Approve' ? (
          <Stamp approval={event} completed />
        ) : event?.action === 'Reject' ? (
          <p className="note bad">
            Completion rejected by {personText(event.by)} ·{' '}
            {formatDateTimeWib(new Date(event.actedAt))}: {event.note}
          </p>
        ) : event?.action === 'Request_Completion' ? (
          <div className="kv-row">
            <span className="grow">
              Completion requested by {personText(event.by)} ·{' '}
              {formatDateTimeWib(new Date(event.actedAt))}
            </span>
            <StatusPill tone="warning">Waiting for approval</StatusPill>
          </div>
        ) : (
          <div className="stamp">Not requested yet</div>
        )}
      </div>
    </div>
  );
}
