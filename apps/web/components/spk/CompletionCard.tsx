'use client';

import {
  formatDateTimeWib,
  formatTimeWib,
  type SpkDetail as Detail,
  type SpkDetailApproval,
} from '@bmi/shared';
import { useRef, useState } from 'react';
import type { SpksApi } from '../../lib/spks-api';
import { Button } from '../kit/Button';
import { StatusPill } from '../kit/StatusPill';
import { personText } from './spk-format';

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const requestOf = (approvals: readonly SpkDetailApproval[]) =>
  approvals.findLast((row) => row.stage === 'Completion' && row.action === 'Request_Completion') ??
  null;
const decisionOf = (approvals: readonly SpkDetailApproval[]) =>
  approvals.findLast(
    (row) => row.stage === 'Completion' && (row.action === 'Approve' || row.action === 'Reject'),
  ) ?? null;

/**
 * DEC-167 [C2]: a completion waits only while its last request is newer than the last decision.
 * After Request, Reject, Request the SPK waits again and the old rejection is past.
 */
const isWaiting = (approvals: readonly SpkDetailApproval[]) => {
  const request = approvals.findLastIndex(
    (row) => row.stage === 'Completion' && row.action === 'Request_Completion',
  );
  if (request === -1) return false;
  const decision = approvals.findLastIndex(
    (row) => row.stage === 'Completion' && (row.action === 'Approve' || row.action === 'Reject'),
  );
  return request > decision;
};

/**
 * DEC-166, DEC-167: the Completion card of SPKDetailVerify. The request posts at the version on
 * screen (NFR-03); the Approver's two buttons open CompletionReview; a decided completion reads its
 * stamp. Every control comes from the server's `completion.allowedActions` and `completion.refusal`
 * (DEC-93 L3, C-18).
 */
export function CompletionCard({
  detail,
  api,
  navigate,
  onReload,
}: {
  detail: Detail;
  api: Pick<SpksApi, 'requestCompletion'>;
  navigate: (path: string) => void;
  onReload: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // NFR-01: one key per request; the key rotates after a success so the next request is a new action.
  const key = useRef(newKey());
  const waiting = isWaiting(detail.approvals);
  const requested = waiting ? requestOf(detail.approvals) : null;
  const decision = decisionOf(detail.approvals);
  const can = (action: 'request' | 'approve' | 'reject') =>
    detail.completion.allowedActions.includes(action);
  const reviewPath = `/approvals/spk/${detail.spk.id}/completion`;

  const request = async () => {
    setBusy(true);
    setError(null);
    const outcome = await api.requestCompletion(
      detail.spk.id,
      { version: detail.spk.version },
      key.current,
    );
    setBusy(false);
    if (outcome.ok) {
      key.current = newKey();
      onReload();
    } else {
      setError(outcome.message);
      if (outcome.status === 409) onReload();
    }
  };

  return (
    <section className="card" aria-label="Completion">
      <h2>Completion</h2>
      {decision?.action === 'Approve' ? (
        <div className="stamp done">
          Completed · {personText(decision.by)}
          <div className="small">{formatDateTimeWib(new Date(decision.actedAt))}</div>
          {decision.selfApproved && <div className="small">Self-approved</div>}
        </div>
      ) : (
        <>
          {requested ? (
            <div className="kv-row">
              <span className="grow">
                Completion requested by {personText(requested.by)} ·{' '}
                {formatTimeWib(new Date(requested.actedAt))}
              </span>
              <StatusPill tone="warning">Waiting for approval</StatusPill>
            </div>
          ) : (
            <div className="stamp">Completion stamp: Approver</div>
          )}
          {!requested && can('request') && (
            <div className="bar">
              <Button variant="primary" disabled={busy} onClick={() => void request()}>
                Request completion approval
              </Button>
            </div>
          )}
          {!requested && !can('request') && !decision && detail.completion.refusal && (
            <>
              <div className="bar">
                <Button variant="primary" disabled>
                  Request completion approval
                </Button>
              </div>
              <p className="small muted">{detail.completion.refusal}</p>
            </>
          )}
          {requested && (can('approve') || can('reject')) && (
            <div className="bar">
              {can('reject') && (
                <Button variant="danger" onClick={() => navigate(`${reviewPath}?focus=reason`)}>
                  Reject
                </Button>
              )}
              {can('approve') && (
                <Button variant="primary" onClick={() => navigate(reviewPath)}>
                  Approve completion
                </Button>
              )}
            </div>
          )}
        </>
      )}
      {error && (
        <p className="refusal" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
