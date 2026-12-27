'use client';

import type { SpkDetail, WorkflowDecision } from '@bmi/shared';
import { useMemo, useState } from 'react';
import type { SpksApi } from '../../../lib/spks-api';
import { layoutPositions, readinessGroups, type ComposerPlanDraft } from './model';
import { DecideDialog, type DecideResult } from './DecideDialog';

/** DEC-199: a saved graph that is not one linear chain gets the read-only overview. */
export function isNonLinearWorkflow(detail: SpkDetail): boolean {
  const workflow = detail.workflow;
  if (!workflow) return false;
  if (workflow.gateways.length > 0) return true;
  // Old in-memory fixtures and pre-backfill saved SPKs carry no edges: keep the legacy tracker.
  if (workflow.edges.length === 0) return false;
  if (workflow.edges.length !== Math.max(0, detail.steps.length - 1)) return true;
  const incoming = new Map<string, number>();
  const outgoing = new Map<string, number>();
  for (const edge of workflow.edges) {
    incoming.set(edge.toKey, (incoming.get(edge.toKey) ?? 0) + 1);
    outgoing.set(edge.fromKey, (outgoing.get(edge.fromKey) ?? 0) + 1);
  }
  return [...incoming.values(), ...outgoing.values()].some((count) => count > 1);
}

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * TASK-319/DEC-199: read-only workflow DAG overview for SPKDetail and SPKDetailVerify from the
 * existing SpkDetail.workflow read model. It has no editing controls and writes only via Decide… on
 * a held split whose allowedActions includes decide.
 */
export function WorkflowOverview({
  detail,
  api,
  onDecided,
}: {
  detail: SpkDetail;
  api: SpksApi;
  onDecided: () => void;
}) {
  const [view, setView] = useState<'Flow' | 'List'>('Flow');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [deciding, setDeciding] = useState<WorkflowDecision | null>(null);
  const plan: ComposerPlanDraft = useMemo(
    () => ({
      steps: detail.steps.map((step) => ({
        key: `Step:${step.id}`,
        module: step.name,
        executorRoles: step.executorRoles,
        verifierRole: 'Planner',
        isOptional: false,
        options: {},
        details: {},
        title: step.title ?? null,
        instructions: null,
        nextUnlock: 'On_Submit',
        joinMode: 'AND',
        splitMode: 'AND',
        splitDeciderRole: null,
        splitDefaultBranchKey: null,
      })),
      gateways: detail.workflow.gateways.map((gateway) => ({
        key: gateway.key,
        kind: gateway.kind,
        splitDeciderRole: gateway.splitDeciderRole,
        splitDefaultBranchKey: gateway.splitDefaultBranchKey,
      })),
      edges: detail.workflow.edges.map((edge) => ({
        key: `edge:${edge.id}`,
        from: edge.fromKey,
        to: edge.toKey,
        branchKey: edge.branchKey,
        condition: edge.condition as ComposerPlanDraft['edges'][number]['condition'],
        isDefault: edge.isDefault,
      })),
    }),
    [detail],
  );
  const positions = useMemo(() => layoutPositions(plan), [plan]);
  const sizeFor = (key: string) =>
    key.startsWith('Gateway:') ? { w: 64, h: 64 } : { w: 210, h: 86 };
  const pointFor = (key: string, side: 'in' | 'out') => {
    const pos = positions[key] ?? { x: 0, y: 0 };
    const size = sizeFor(key);
    return { x: pos.x + (side === 'out' ? size.w : 0), y: pos.y + size.h / 2 };
  };
  const decisionFor = (key: string): WorkflowDecision | undefined => {
    const [kind, rawId] = key.split(':');
    const id = Number(rawId);
    return detail.workflow.decisions.find(
      (decision) =>
        decision.ownerKind === (kind === 'Gateway' ? 'Gateway' : 'Step') && decision.ownerId === id,
    );
  };
  const titleOf = (key: string) => {
    if (key.startsWith('Step:')) {
      const step = detail.steps.find((one) => `Step:${one.id}` === key);
      return step?.title?.trim() || step?.name || key;
    }
    const gateway = detail.workflow.gateways.find((one) => one.key === key);
    return gateway ? gateway.kind.replace('_', ' ') : key;
  };
  const statusOf = (key: string) => {
    if (key.startsWith('Step:')) {
      const step = detail.steps.find((one) => `Step:${one.id}` === key);
      return step?.status ?? 'Unknown';
    }
    const gateway = detail.workflow.gateways.find((one) => one.key === key);
    return gateway?.status ?? 'Unknown';
  };
  const runtimeOf = (edgeKey: string) => {
    const id = Number(edgeKey.replace('edge:', ''));
    return detail.workflow.edges.find((one) => one.id === id);
  };
  const decide = async (decisionId: number, branchKeys: string[]): Promise<DecideResult> => {
    const outcome = await api.decide(detail.spk.id, decisionId, { branchKeys }, newKey());
    if (!outcome.ok) return { ok: false, message: outcome.message };
    onDecided();
    return { ok: true };
  };

  const decisionButton = (key: string) => {
    const decision = decisionFor(key);
    if (!decision) return null;
    const held = decision.status === 'Held';
    const canDecide = held && decision.allowedActions.includes('decide');
    return (
      <div className="composer-runtime-decision">
        <span className="small">
          {decision.mode} split · {held ? 'Needs_Decision' : decision.status} · source{' '}
          {decision.source ?? 'none'}
          {decision.decidedBy ? ` · ${decision.decidedBy.name}` : ''}
          {decision.decidedAt ? ` · ${decision.decidedAt}` : ''}
          {decision.defaultBranchKey ? ` · default ${decision.defaultBranchKey}` : ''}
        </span>
        {canDecide && (
          <button
            type="button"
            className="btn btn-primary"
            aria-label={`Decide ${decision.mode} split at ${decision.nodeTitle}`}
            onClick={() => setDeciding(decision)}
          >
            Decide…
          </button>
        )}
      </div>
    );
  };

  const edgeList = (
    <ul aria-label="Workflow edges" className="composer-overview-edges">
      {plan.edges.map((edge) => {
        const saved = runtimeOf(edge.key);
        const state =
          saved?.active === true
            ? 'Active'
            : saved?.active === false
              ? 'Not taken'
              : 'Not evaluated';
        return (
          <li key={edge.key}>
            {titleOf(edge.from)} → {titleOf(edge.to)}
            {edge.branchKey ? ` · branch ${edge.branchKey}` : ''}
            {edge.isDefault ? ' · default' : ''} · {state}
            {saved?.conditionResult === true
              ? ' · condition true'
              : saved?.conditionResult === false
                ? ' · condition false'
                : saved?.conditionResult === null
                  ? ' · condition not evaluated'
                  : ''}
          </li>
        );
      })}
    </ul>
  );

  return (
    <section className="workflow-overview card white" aria-label="Workflow overview">
      <div className="composer-toolbar">
        <div role="group" aria-label="Workflow overview view">
          {(['Flow', 'List'] as const).map((one) => (
            <button
              key={one}
              type="button"
              className="btn btn-secondary"
              aria-pressed={view === one}
              onClick={() => setView(one)}
            >
              {one}
            </button>
          ))}
        </div>
        <span className="small muted">Read-only workflow · saved graph</span>
      </div>
      {view === 'Flow' ? (
        <>
          <div
            role="list"
            aria-label="Workflow nodes"
            data-testid="workflow-overview-flow"
            className="flow-viewport workflow-overview-flow"
          >
            <div className="flow-zoom" role="group" aria-label="Overview zoom">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((v) => Math.max(0.5, v - 0.1))}
              >
                −
              </button>
              <span>{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((v) => Math.min(2, v + 0.1))}
              >
                +
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
              >
                Fit
              </button>
            </div>
            <div
              className="flow-world"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: '0 0',
              }}
            >
              <svg className="flow-wires" aria-hidden="true">
                <defs>
                  <marker
                    id="flow-arrow-overview"
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
                  </marker>
                </defs>
                {plan.edges.map((edge) => {
                  const a = pointFor(edge.from, 'out');
                  const b = pointFor(edge.to, 'in');
                  const d = `M ${a.x} ${a.y} C ${a.x + 70} ${a.y}, ${b.x - 70} ${b.y}, ${b.x} ${b.y}`;
                  const saved = runtimeOf(edge.key);
                  const state =
                    saved?.active === true ? 'active' : saved?.active === false ? 'not-taken' : '';
                  return (
                    <g key={edge.key} className={`flow-edge-group ${state}`}>
                      <path
                        className={`flow-edge ${state}`}
                        d={d}
                        markerEnd="url(#flow-arrow-overview)"
                      />
                      {edge.branchKey && (
                        <text
                          className="flow-edge-label"
                          x={(a.x + b.x) / 2}
                          y={(a.y + b.y) / 2 - 7}
                          textAnchor="middle"
                        >
                          {edge.branchKey}
                          {edge.isDefault ? ' ★' : ''}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
              {[
                ...plan.steps.map((step) => step.key),
                ...plan.gateways.map((gateway) => gateway.key),
              ].map((key) => {
                const decision = decisionFor(key);
                const gateway = detail.workflow.gateways.find((one) => one.key === key);
                const outgoing = plan.edges.filter((edge) => edge.from === key);
                const activeBranches = outgoing
                  .filter((edge) => runtimeOf(edge.key)?.active === true)
                  .map((edge) => edge.branchKey)
                  .filter(Boolean);
                const notTaken = outgoing
                  .filter((edge) => runtimeOf(edge.key)?.active === false)
                  .map((edge) => edge.branchKey)
                  .filter(Boolean);
                return (
                  <div
                    key={key}
                    role="listitem"
                    className={`composer-node card white${gateway ? ' composer-gateway' : ''}`}
                    data-node-key={key}
                    style={{
                      position: 'absolute',
                      left: positions[key]?.x ?? 0,
                      top: positions[key]?.y ?? 0,
                      width: gateway ? 64 : 210,
                    }}
                  >
                    {gateway ? (
                      <>
                        <div className="fgw">
                          <div className="dia">
                            <span>
                              {gateway.kind.split('_')[0]?.toUpperCase()}
                              <br />
                              {gateway.kind.split('_')[1]?.toUpperCase()}
                            </span>
                          </div>
                        </div>
                        <span className="flow-gw-status small">{statusOf(key)}</span>
                      </>
                    ) : (
                      <>
                        <b>{titleOf(key)}</b>
                        <span className="small muted">Step · {statusOf(key)}</span>
                      </>
                    )}
                    {activeBranches.length > 0 && (
                      <span className="small">Active: {activeBranches.join(', ')}</span>
                    )}
                    {notTaken.length > 0 && (
                      <span className="small">Not taken: {notTaken.join(', ')}</span>
                    )}
                    {decision && (
                      <details>
                        <summary>Decision detail</summary>
                        <pre className="small">
                          {JSON.stringify(decision.conditionSnapshot ?? {}, null, 2)}
                        </pre>
                      </details>
                    )}
                    {decisionButton(key)}
                  </div>
                );
              })}
            </div>
          </div>
          {edgeList}
        </>
      ) : (
        <div data-testid="workflow-overview-list">
          {readinessGroups(plan).map((group) => (
            <section key={group.level} aria-label={group.label}>
              <h4>{group.label}</h4>
              <ul>
                {group.keys.map((key) => (
                  <li key={key} className="composer-row card white">
                    <b>{titleOf(key)}</b> <span className="small">{statusOf(key)}</span>
                    {decisionButton(key)}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {deciding && (
        <DecideDialog
          decision={deciding}
          onCancel={() => setDeciding(null)}
          onConfirm={(branchKeys) => decide(deciding.id, branchKeys)}
        />
      )}
    </section>
  );
}
