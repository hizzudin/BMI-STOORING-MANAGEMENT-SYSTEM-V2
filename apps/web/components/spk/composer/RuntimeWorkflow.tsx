'use client';

import type { Spk, WorkflowDecision } from '@bmi/shared';
import { useState } from 'react';
import type { SpksApi } from '../../../lib/spks-api';
import { DecisionDialog } from './DecisionDialog';

const kindLabel = (kind: string) =>
  kind
    .replace('_', ' ')
    .replace('And', 'AND')
    .replace('Xor', 'XOR')
    .replace('Or', 'OR')
    .replace('Split', 'split')
    .replace('Join', 'join');

/** TASK-319 Task 8: read-only after-run projection of SpkDetail.workflow. */
export function RuntimeWorkflow({
  spk,
  api,
  onDecided,
}: {
  spk: Pick<Spk, 'id' | 'steps' | 'workflow'>;
  api: Pick<SpksApi, 'decideSplit'>;
  onDecided?: () => void;
}) {
  const workflow = spk.workflow ?? { gateways: [], edges: [] };
  const [active, setActive] = useState<WorkflowDecision | null>(null);
  const decisions = 'decisions' in workflow ? (workflow.decisions as WorkflowDecision[]) : [];
  const title = (key: string) => {
    const step = spk.steps.find((item) => item.key === key);
    if (step) return step.title?.trim() || step.module;
    const gateway = workflow.gateways.find((item) => item.key === key);
    if (gateway) return `${kindLabel(gateway.kind)} gateway`;
    return key;
  };
  return (
    <section className="runtime-workflow" aria-label="Workflow runtime">
      <h4>Workflow runtime</h4>
      <ul className="runtime-edges">
        {workflow.edges.map((edge) => (
          <li
            key={edge.id}
            className={
              edge.active === true
                ? 'is-active'
                : edge.active === false
                  ? 'is-inactive'
                  : 'is-pending'
            }
            data-active={edge.active === null ? 'pending' : String(edge.active)}
          >
            {title(edge.fromKey)} → {title(edge.toKey)}
            {edge.branchKey ? ` · ${edge.branchKey}` : ''}
            {edge.conditionResult !== null
              ? ` · ${edge.conditionResult ? 'taken' : 'not taken'}`
              : ''}
            {edge.active === true
              ? ' · active'
              : edge.active === false
                ? ' · skipped'
                : ' · pending'}
          </li>
        ))}
      </ul>
      {decisions.map((decision) => (
        <article key={decision.id} className="runtime-decision">
          <b>{decision.nodeTitle}</b> <span>{decision.status}</span>
          {decision.status === 'Held' && decision.allowedActions.includes('decide') && (
            <button
              type="button"
              aria-label={`Decide ${decision.nodeTitle}`}
              onClick={() => setActive(decision)}
            >
              Decide…
            </button>
          )}
          {decision.status === 'Decided' && (
            <p className="small muted">
              {decision.source} · {decision.activeBranchKeys.join(', ')}
            </p>
          )}
        </article>
      ))}
      {active && (
        <DecisionDialog
          api={api}
          spkId={spk.id}
          decision={active}
          onClose={() => setActive(null)}
          onDecided={() => {
            setActive(null);
            onDecided?.();
          }}
        />
      )}
    </section>
  );
}
