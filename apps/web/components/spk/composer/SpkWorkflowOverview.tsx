'use client';

import type { Spk, SpkDetail } from '@bmi/shared';
import type { SpksApi } from '../../../lib/spks-api';
import { Composer } from './Composer';
import { RuntimeWorkflow } from './RuntimeWorkflow';
import { normalizePlan, type ComposerPlan, type ComposerStepDraft } from './model';
import { isLinearPlan } from './create-spk-plan';

/** DEC-199/204: the read-only overview uses the same composer vocabulary as the authoring Flow. */
export function overviewPlan(
  steps: SpkDetail['steps'],
  workflow: SpkDetail['workflow'],
): ComposerPlan {
  // SpkDetailStep has its own assignment id and name, not the authoring SpkStep.key/module
  // fields. Workflow edges are keyed by the canonical `Step:<assignment id>`; mapping by
  // sequenceNo would orphan every edge and make a legacy linear SPK look like a DAG.
  const planSteps: ComposerStepDraft[] = steps.map((step) => ({
    key: `Step:${step.id}`,
    module: step.name,
    executorRoles: step.executorRoles,
    verifierRole: 'Planner',
    isOptional: false,
    options: {},
    details: {},
    title: step.title?.trim() || step.name,
    instructions: null,
    nextUnlock: 'On_Submit',
    joinMode: 'AND',
    splitMode: 'AND',
    splitDeciderRole: null,
    splitDefaultBranchKey: null,
  }));
  return normalizePlan({
    steps: planSteps,
    gateways: workflow.gateways.map((gateway) => ({
      key: `Gateway:${gateway.id}`,
      kind: gateway.kind,
      splitDeciderRole: gateway.splitDeciderRole,
      splitDefaultBranchKey: gateway.splitDefaultBranchKey,
    })),
    edges: workflow.edges.map((edge) => ({
      key: `workflow-edge-${edge.id}`,
      from: edge.fromKey,
      to: edge.toKey,
      branchKey: edge.branchKey,
      condition: (edge.condition as ComposerPlan['edges'][number]['condition']) ?? null,
      isDefault: edge.isDefault,
    })),
  });
}

export function isLinearWorkflow(
  steps: SpkDetail['steps'],
  workflow: SpkDetail['workflow'],
): boolean {
  return isLinearPlan(overviewPlan(steps, workflow));
}

/** Replaces only StepTracker for a non-linear graph; StepCards stay below on both detail modes. */
export function SpkWorkflowOverview({
  detail,
  api,
  onDecided,
}: {
  detail: Pick<SpkDetail, 'spk' | 'steps' | 'workflow'>;
  api: Pick<SpksApi, 'decideSplit'>;
  onDecided: () => void;
}) {
  const plan = overviewPlan(detail.steps, detail.workflow);
  return (
    <div className="spk-workflow-overview" aria-label="Workflow overview">
      <Composer plan={plan} modules={[]} readOnly onChange={() => undefined} catalogue={[]} />
      <RuntimeWorkflow
        spk={{
          id: detail.spk.id,
          steps: detail.steps as unknown as Spk['steps'],
          workflow: detail.workflow as unknown as Spk['workflow'],
        }}
        api={api}
        onDecided={onDecided}
      />
    </div>
  );
}
