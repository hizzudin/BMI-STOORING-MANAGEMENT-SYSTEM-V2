import type { CompletionRequest } from '@bmi/shared';
import type { ClockPort } from '../../ports/clock.js';
import type { IdempotentRequest } from '../../ports/idempotency.js';
import type { SpkGateways } from '../../ports/spks.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { runIdempotent, type IdempotentResponse } from '../idempotency/run-idempotent.js';
import { ActionRefusedError, assertAllowed, NOT_ALLOWED, type Actor } from '../iam/actions.js';
import { approverRecipients } from './approver-notices.js';
import { COMPLETION_REQUEST_POLICY, completionConflict } from './completion-policies.js';
import { SpkNotFoundError } from './spk-service.js';

/** 409: the SPK or a step does not allow the request now (DEC-166, AC-ENG-002). */
export class CompletionConflictError extends Error {
  constructor(sentence: string) {
    super(sentence);
    this.name = 'CompletionConflictError';
  }
}

/**
 * DEC-166, DEC-167: the completion request of a Planner or the System Admin. One transaction under
 * an Idempotency-Key (NFR-01): the SPK lock, then the step statuses, the conflict (409), the policy
 * (403), the request time at the version on screen (NFR-03), the approval row, the audit record and
 * the notices to the Approvers. No step and no status changes; the decision is separate.
 */
export class CompletionService {
  constructor(
    private readonly unitOfWork: UnitOfWork<SpkGateways>,
    private readonly clock: ClockPort,
  ) {}

  request(
    actor: Actor,
    spkId: number,
    body: CompletionRequest,
    key: Omit<IdempotentRequest, 'userId'>,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const spk = await gateways.spks.findById(spkId, { forUpdate: true });
      if (!spk) throw new SpkNotFoundError();
      const record = {
        status: spk.status,
        completionRequestedAt: spk.completionRequestedAt,
        steps: await gateways.steps.statuses(spkId),
      };
      const conflict = completionConflict(record);
      if (conflict) throw new CompletionConflictError(conflict);
      assertAllowed(COMPLETION_REQUEST_POLICY, actor, record, 'request');
      const role = actor.user.role;
      if (!role) throw new ActionRefusedError('request', NOT_ALLOWED);
      const now = this.clock.now();
      await gateways.spks.requestCompletion(spkId, body.version, now);
      await gateways.spks.insertApproval({
        spkId,
        stage: 'Completion',
        action: 'Request_Completion',
        actedBy: actor.user.id,
        approverRole: role,
        actedAt: now,
      });
      await gateways.audit.write({
        entity: 'spk',
        entityId: spkId,
        action: 'completion_request',
        before: { completionRequestedAt: spk.completionRequestedAt },
        after: { completionRequestedAt: now },
        userId: actor.user.id,
        userRole: role,
      });
      const recipients = await approverRecipients(gateways, this.clock, 'spk_completion');
      await gateways.notifications.send(recipients, {
        kind: 'Approval',
        title: `${spk.spkNumber} waits for completion approval`,
        body: `Completion approval · ${spk.vehicle.licensePlate} · ${spk.title}`,
        linkRecord: `/approvals/spk/${spkId}/completion`,
        dedupeKey: `spk:${spkId}:completion-request:v${body.version}`,
      });
      return {
        status: 200,
        body: {
          spk: {
            id: spkId,
            status: spk.status,
            version: body.version + 1,
            completionRequestedAt: now.toISOString(),
          },
        },
      };
    });
  }
}
