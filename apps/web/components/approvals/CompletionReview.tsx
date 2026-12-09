'use client';

import {
  formatDateTimeWib,
  formatKm,
  formatRupiah,
  formatTimeWib,
  type CompletionReview as Review,
  type StoredFile,
} from '@bmi/shared';
import { useEffect, useRef, useState } from 'react';
import type { ApprovalsApi } from '../../lib/approvals-api';
import { PhotoViewer } from '../files/PhotoViewer';
import { Button } from '../kit/Button';
import { Icon } from '../kit/Icon';
import { StatusPill } from '../kit/StatusPill';
import { PageHead } from '../shell/AppShell';
import {
  personText,
  PRIORITY_TONES,
  slotText,
  STATUS_TONES,
  statusText,
  STEP_TONES,
} from '../spk/spk-format';

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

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

const empty = (text: string) => <p className="muted">{text}</p>;

/**
 * CompletionReview (TASK-210, specs/design.md 5.34, DEC-166, DEC-167): the SPK with its steps, the
 * Parts and services lines and the evidence, and the Approver's decision card. It reads the SPK in
 * any status, so a decided completion still shows its stamp. The exact sentences and buttons come
 * from the server; Reject needs a reason (C-25) and the decision commits at once (C-24).
 */
export function CompletionReview({
  api,
  id,
  focusReason = false,
}: {
  api: ApprovalsApi;
  id: number;
  focusReason?: boolean;
}) {
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  // DEC-167 [N12]: the stamp is pressed in once, after the decision; none under reduced motion.
  const [fresh, setFresh] = useState(false);
  const [viewing, setViewing] = useState<{
    files: StoredFile[];
    start: number;
    step: string;
    slot: string;
  } | null>(null);
  const reasonField = useRef<HTMLTextAreaElement>(null);
  const attempt = useRef<{ what: string; key: string } | null>(null);

  useEffect(() => {
    let current = true;
    void api.completionReview(id).then((outcome) => {
      if (!current) return;
      if (outcome.ok) setReview(outcome.data.review);
      else setError(outcome.message);
    });
    return () => {
      current = false;
    };
  }, [api, id]);

  useEffect(() => {
    if (focusReason && review) reasonField.current?.focus();
  }, [focusReason, review]);

  if (!review) {
    return (
      <>
        <PageHead crumb="Approvals" title="Completion review" />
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

  const decide = async (action: 'approve' | 'reject') => {
    const text = reason.trim();
    const what = action === 'reject' ? `reject:${text}` : 'approve';
    if (attempt.current?.what !== what) attempt.current = { what, key: newKey() };
    setBusy(true);
    const outcome =
      action === 'approve'
        ? await api.approveCompletion(id, { version: review.version }, attempt.current.key)
        : await api.rejectCompletion(
            id,
            { version: review.version, reason: text },
            attempt.current.key,
          );
    setBusy(false);
    if (outcome.ok) {
      setReview(outcome.data.review);
      setFresh(true);
      setError(null);
    } else setError(outcome.message);
  };

  const may = (action: 'approve' | 'reject') => review.allowedActions.includes(action);
  const decides = may('approve') || may('reject');
  const document = Number(review.costs.document) > 0;
  const history = [
    { at: review.requestedAt, what: `Requested completion by ${personText(review.requestedBy)}` },
    ...review.steps
      .filter((step) => step.verifiedAt)
      .map((step) => ({
        at: step.verifiedAt as string,
        what: `Verified step ${step.sequenceNo} ${step.name}${
          step.verifiedBy ? ` by ${personText(step.verifiedBy)}` : ''
        }`,
      })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  return (
    <>
      <PageHead
        crumb={`Approvals / ${review.spkNumber}`}
        title="Completion review"
        status={
          <>
            <StatusPill tone={STATUS_TONES[review.status]}>{statusText(review.status)}</StatusPill>
            {/* DEC-167 [N11]: the artboard's second pill names the kind; the priority stays. */}
            <StatusPill tone="info">Completion</StatusPill>
            <StatusPill tone={PRIORITY_TONES[review.priority]}>{review.priority}</StatusPill>
          </>
        }
        actions={
          <>
            {/* TASK-212 (DEC-171): the Approver opens the same Not final document before deciding. */}
            <a className="btn" href={`/spk/${review.spkId}/document`}>
              Open SPK document
            </a>
            <a className="btn" href="/approvals">
              Back to inbox
            </a>
          </>
        }
      />
      <div className="review-body">
        <div>
          <section className="card" aria-label="SPK and evidence">
            <h2>
              {review.spkNumber} · {review.vehicle.licensePlate} · {review.category}
            </h2>
            <p className="b">{review.title}</p>
            <p className="muted">{review.description}</p>
            <p className="small muted">
              {review.vehicle.licensePlate} · {review.vehicle.className} ·{' '}
              {formatKm(review.vehicle.currentOdometer)} · created by {personText(review.createdBy)}{' '}
              · requested completion by {personText(review.requestedBy)}{' '}
              {formatDateTimeWib(new Date(review.requestedAt))}
            </p>
            <hr className="rule" />
            <h3>Steps</h3>
            {review.steps.length === 0
              ? empty('No steps.')
              : review.steps.map((step) => (
                  <div key={step.sequenceNo} className="stepcard">
                    <span className="num">{step.sequenceNo}</span>
                    <div className="grow">
                      <b>{step.name}</b>
                      <div className="small muted">
                        Executed by {step.executedBy ? personText(step.executedBy) : '—'} ·
                        submitted{' '}
                        {step.submittedAt ? formatTimeWib(new Date(step.submittedAt)) : '—'} ·
                        verified by {step.verifiedBy ? personText(step.verifiedBy) : '—'}{' '}
                        {step.verifiedAt ? formatTimeWib(new Date(step.verifiedAt)) : ''}
                      </div>
                    </div>
                    <StatusPill tone={STEP_TONES[step.status]}>
                      {statusText(step.status)}
                    </StatusPill>
                  </div>
                ))}
            <hr className="rule" />
            <h3>Parts and services</h3>
            {review.lines.length === 0 ? (
              empty('No parts or services.')
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Source</th>
                      <th className="num">Quantity</th>
                      <th className="num">Price</th>
                      <th className="num">Total</th>
                      <th>Step</th>
                    </tr>
                  </thead>
                  <tbody>
                    {review.lines.map((line, index) => (
                      <tr key={index}>
                        <td>{line.item}</td>
                        <td>{line.source}</td>
                        <td className="num">
                          {line.quantity}
                          {line.unit ? ` ${line.unit}` : ''}
                        </td>
                        <td className="num">{formatRupiah(line.price)}</td>
                        <td className="num">{formatRupiah(line.total)}</td>
                        <td>{line.step}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <hr className="rule" />
            <h3>Evidence</h3>
            {review.evidence.length === 0
              ? empty('No photos or invoices.')
              : review.evidence.map((step) => (
                  <div key={step.sequenceNo} className="verify-files">
                    <div className="small muted">
                      Step {step.sequenceNo} · {step.name}
                    </div>
                    {step.slots.map((group) => (
                      <div key={group.slot}>
                        <div className="small muted">{slotText(group.slot)}</div>
                        <ul className="thumbs" aria-label={`${slotText(group.slot)} files`}>
                          {group.files.map((file) => (
                            <Thumb
                              key={file.id}
                              file={file}
                              onOpen={() =>
                                setViewing({
                                  files: step.slots.flatMap((one) => one.files),
                                  start: step.slots
                                    .flatMap((one) => one.files)
                                    .findIndex((one) => one.id === file.id),
                                  step: step.name,
                                  slot: group.slot,
                                })
                              }
                            />
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                ))}
          </section>
        </div>
        <div>
          <section className="card" aria-label="Cost">
            <h3>Cost</h3>
            <div className="kv-row">
              <span className="grow">Parts</span>
              <b>{formatRupiah(review.costs.parts)}</b>
            </div>
            <div className="kv-row">
              <span className="grow">Services</span>
              <b>{formatRupiah(review.costs.services)}</b>
            </div>
            <div className="kv-row">
              <span className="grow">Stooring</span>
              <b>{formatRupiah(review.costs.stooring)}</b>
            </div>
            {document && (
              <div className="kv-row">
                <span className="grow">Document</span>
                <b>{formatRupiah(review.costs.document)}</b>
              </div>
            )}
            <div className="kv-row">
              <span className="grow">
                <b>Total</b>
              </span>
              <b>{formatRupiah(review.costs.total)}</b>
            </div>
          </section>
          <section className="card decision" aria-label="Decision">
            <h3>Decision</h3>
            {review.decision ? (
              <>
                <div className={fresh ? 'stamp done stamp-in' : 'stamp done'}>
                  {review.decision.action === 'Approve' ? 'Completed' : 'Rejected'} ·{' '}
                  {personText(review.decision.by)}
                  <div className="small">{formatDateTimeWib(new Date(review.decision.at))}</div>
                  {review.decision.selfApproved && <div className="small">Self-approved</div>}
                </div>
                {review.decision.reason && (
                  <p>
                    <span className="small muted">Reason</span>
                    <br />
                    {review.decision.reason}
                  </p>
                )}
                <p className="b">Decided</p>
                <a className="btn" href="/approvals">
                  Back to inbox
                </a>
              </>
            ) : (
              <>
                <div className="stamp">Completion stamp: Approver</div>
                {decides ? (
                  <>
                    <div className="field">
                      <label htmlFor="completion-reason">Reason (required to reject)</label>
                      <textarea
                        id="completion-reason"
                        ref={reasonField}
                        className="input"
                        rows={2}
                        maxLength={500}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                      />
                    </div>
                    <div className="bar">
                      <span className="grow" />
                      {may('reject') && (
                        <Button
                          variant="danger"
                          disabled={busy || reason.trim() === ''}
                          onClick={() => void decide('reject')}
                        >
                          Reject
                        </Button>
                      )}
                      {may('approve') && (
                        <Button
                          variant="primary"
                          disabled={busy}
                          onClick={() => void decide('approve')}
                        >
                          Approve completion
                        </Button>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="muted">You cannot decide this item.</p>
                )}
                {review.refusal && (
                  <p className="small muted" role="note">
                    {review.refusal}
                  </p>
                )}
              </>
            )}
            {error && (
              <p className="refusal" role="alert">
                {error}
              </p>
            )}
          </section>
          <section className="card" aria-label="Rules">
            <h3>Rules</h3>
            <p className="small muted">
              Completion needs every step verified or skipped. A Completed SPK is never reopened; a
              mistake found later is fixed outside the SPK.
            </p>
          </section>
          <section className="card" aria-label="History">
            <h3>History</h3>
            {history.map((row, index) => (
              <div key={index} className="small muted">
                {row.what} · {formatDateTimeWib(new Date(row.at))}
              </div>
            ))}
          </section>
        </div>
      </div>
      {viewing && viewing.start >= 0 && (
        <PhotoViewer
          files={viewing.files}
          start={viewing.start}
          context={{ step: viewing.step, slot: viewing.slot }}
          slotOf={(file) =>
            review.evidence
              .flatMap((step) => step.slots)
              .find((group) => group.files.some((one) => one.id === file.id))?.slot ?? viewing.slot
          }
          onClose={() => setViewing(null)}
        />
      )}
    </>
  );
}
