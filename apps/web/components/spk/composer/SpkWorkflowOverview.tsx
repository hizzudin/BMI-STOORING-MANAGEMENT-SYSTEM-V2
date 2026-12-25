'use client';

import type { Spk, SpkDetail } from '@bmi/shared';
import type { SpksApi } from '../../../lib/spks-api';
import { Composer } from './Composer';
import { RuntimeWorkflow } from './RuntimeWorkflow';
import { fromSpk, type ComposerPlan } from './model';
import { isLinearPlan } from './create-spk-plan';

/** DEC-199/204: the read-only overview uses the same composer vocabulary as the authoring Flow. */
export function overviewPlan(
  steps: SpkDetail['steps'],
  workflow: SpkDetail['workflow'],
): ComposerPlan {
  return fromSpk({
    steps: steps as unknown as Spk['steps'],
    workflow: workflow as unknown as Spk['workflow'],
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
