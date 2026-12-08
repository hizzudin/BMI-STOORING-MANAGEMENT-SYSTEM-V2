import {
  formatDateTimeWib,
  type ApprovalStage,
  type SpkDetailApproval,
} from '@bmi/shared';
import { StatusPill } from '../kit/StatusPill';
import { personText } from './spk-format';

/** The last approval of a stage, when there is one. */
export const approvalOf = (approvals: SpkDetailApproval[], stage: ApprovalStage) =>
  approvals.findLast((row) => row.stage === stage && row.action === 'Approve');

const lastCompletionRequest = (approvals: SpkDetailApproval[]) =>
  approvals.findLast(
    (row) => row.stage === 'Completion' && row.action === 'Request_Completion',
  ) ?? null;

const lastCompletionRejection = (approvals: SpkDetailApproval[]) =>
  approvals.findLast((row) => row.stage === 'Completion' && row.action === 'Reject') ?? null;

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
  const completion = approvalOf(approvals, 'Completion');
  const request = lastCompletionRequest(approvals);
  const rejection = lastCompletionRejection(approvals);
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
        {completion ? (
          <Stamp approval={completion} completed />
        ) : rejection ? (
          <p className="note bad">
            Completion rejected by {personText(rejection.by)} ·{' '}
            {formatDateTimeWib(new Date(rejection.actedAt))}: {rejection.note}
          </p>
        ) : request ? (
          <div className="kv-row">
            <span className="grow">
              Completion requested by {personText(request.by)} ·{' '}
              {formatDateTimeWib(new Date(request.actedAt))}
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
