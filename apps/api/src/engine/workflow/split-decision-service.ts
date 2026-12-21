import type { SplitDecisionRequest, SplitDecisionResponse } from '@bmi/shared';
import type { Actor } from '../../core/iam/actions.js';
import { runIdempotent, type IdempotentResponse } from '../../core/idempotency/run-idempotent.js';
import { workflowView } from '../../core/steps/workflow-view.js';
import type { ClockPort } from '../../ports/clock.js';
import type { EngineGateways } from '../../ports/engine.js';
import type { IdempotentRequest } from '../../ports/idempotency.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { WorkflowEngine } from './workflow-engine.js';

// TASK-318 (REQ-ENG-021, DEC-198): the command boundary of a held split decision. All writes stay
// inside WorkflowEngine.decide; this service only opens the idempotent transaction and projects
// the answer with the same read model the detail uses.

type Key = Omit<IdempotentRequest, 'userId'>;

export class SplitDecisionService {
  constructor(
    private readonly unitOfWork: UnitOfWork<EngineGateways>,
    private readonly clock: ClockPort,
  ) {}

  decide(
    actor: Actor,
    spkId: number,
    decisionId: number,
    body: SplitDecisionRequest,
    key: Key,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const result = await new WorkflowEngine(gateways).decide(
        spkId,
        decisionId,
        body.branchKeys,
        this.clock.now(),
        actor,
      );
      const people = new Map([
        [actor.user.id, { name: actor.user.name, role: actor.user.role, nip: null }],
      ]);
      const workflow = workflowView(
        {
          steps: result.state.steps.map((step) => ({
            id: step.id,
            sequenceNo: step.sequenceNo,
            title: step.title,
            name: step.moduleName,
            splitMode: step.splitMode,
          })),
          workflow: result.state,
          events: [],
          people,
        },
        actor,
      );
      const decision = workflow.decisions.find((one) => one.id === decisionId);
      if (!decision)
        throw new Error(`Split decision ${decisionId} was not projected after decide.`);
      const response: SplitDecisionResponse = {
        spk: {
          id: result.spk.id,
          status: result.spk.status,
          version: result.spk.version,
        },
        decision,
      };
      return { status: 200, body: response };
    });
  }
}
