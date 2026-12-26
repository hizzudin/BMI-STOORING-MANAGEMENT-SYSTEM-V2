'use client';

import type { ComposerModule, ConditionFieldOption } from '@bmi/shared';
import { useMemo, useState } from 'react';
import { Icon } from '../../kit/Icon';
import { ModulePalette, MODULE_DRAG } from '../ModulePalette';
import {
  addGateway,
  addStep,
  autoLayout,
  connect,
  insertNodeOnEdge,
  listGroups,
  newGatewayDraft,
  newStepDraft,
  removeNode,
  removeEdge,
  rewire,
  type ComposerPlan,
} from './model';
import { StepDetailOverlay } from './StepDetailOverlay';
import { GatewayEditor } from './GatewayEditor';
import { ConditionEditor } from './ConditionEditor';

const gatewayName = (kind: ComposerPlan['gateways'][number]['kind']) =>
  kind
    .replace('_', ' ')
    .replace('And', 'AND')
    .replace('Xor', 'XOR')
    .replace('Or', 'OR')
    .replace('Split', 'split')
    .replace('Join', 'join');

/**
 * TASK-319 Flow view. The plan is owned by CreateSPK; this component only renders one plan and
 * publishes pure edits. Task 5 adds the overlay, Task 6 the gateway editor and Task 7 the List UI.
 */
export function Composer({
  plan,
  modules,
  readOnly,
  onChange,
  onAddModule,
  catalogue = [],
}: {
  plan: ComposerPlan;
  modules: readonly ComposerModule[];
  readOnly: boolean;
  onChange: (plan: ComposerPlan) => void;
  onAddModule?: (module: ComposerModule) => void;
  catalogue?: readonly ConditionFieldOption[];
}) {
  const [undo, setUndo] = useState<ComposerPlan[]>([]);
  const [redo, setRedo] = useState<ComposerPlan[]>([]);
  const [layoutTick, setLayoutTick] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [gatewayKey, setGatewayKey] = useState<string | null>(null);
  const [conditionEdge, setConditionEdge] = useState<string | null>(null);
  const [view, setView] = useState<'Flow' | 'List'>('Flow');
  const layout = useMemo(() => autoLayout(plan), [plan, layoutTick]);
  const stepsByKey = useMemo(() => new Map(plan.steps.map((step) => [step.key, step])), [plan]);
  const gatewaysByKey = useMemo(
    () => new Map(plan.gateways.map((gateway) => [gateway.key, gateway])),
    [plan],
  );
  const groups = useMemo(() => listGroups(plan), [plan]);
  const moduleName = (code: string) => modules.find((module) => module.code === code)?.name ?? code;

  const commit = (next: ComposerPlan) => {
    if (readOnly || next === plan) return;
    setUndo((current) => [...current, plan]);
    setRedo([]);
    onChange(next);
  };
  const undoOne = () => {
    const previous = undo[undo.length - 1];
    if (!previous) return;
    setUndo((current) => current.slice(0, -1));
    setRedo((current) => [plan, ...current]);
    onChange(previous);
  };
  const redoOne = () => {
    const next = redo[0];
    if (!next) return;
    setRedo((current) => current.slice(1));
    setUndo((current) => [...current, plan]);
    onChange(next);
  };
  const nodeIds = [
    ...plan.steps.map((step) => step.key),
    ...plan.gateways.map((gateway) => gateway.key),
  ];
  const position = (key: string, index: number) => layout[key] ?? { x: 64 + index * 240, y: 64 };

  return (
    <div className={readOnly ? 'composer-flow is-readonly' : 'composer-flow'}>
      {!readOnly && (
        <div className="composer-toolbar" role="toolbar" aria-label="Workflow composer">
          <button type="button" aria-pressed={view === 'Flow'} onClick={() => setView('Flow')}>
            Flow
          </button>
          <button type="button" aria-pressed={view === 'List'} onClick={() => setView('List')}>
            List
          </button>
          <button type="button" onClick={undoOne} disabled={undo.length === 0}>
            Undo
          </button>
          <button type="button" onClick={redoOne} disabled={redo.length === 0}>
            Redo
          </button>
          <button type="button" onClick={() => commit(addGateway(plan, newGatewayDraft()))}>
            Add gateway
          </button>
          <button type="button" onClick={() => setLayoutTick((tick) => tick + 1)}>
            Auto layout
          </button>
        </div>
      )}
      <div className="composer-flow-body">
        {!readOnly && (
          <div className="composer-palette">
            <ModulePalette
              modules={modules}
              readOnly={false}
              onAdd={(module) =>
                onAddModule ? onAddModule(module) : commit(addStep(plan, newStepDraft(module)))
              }
            />
          </div>
        )}
        <section
          className="flow-canvas"
          aria-label="Workflow Flow"
          hidden={view === 'List'}
          onDragOver={(event) => {
            if (!readOnly && event.dataTransfer.types.includes(MODULE_DRAG)) event.preventDefault();
          }}
          onDrop={(event) => {
            if (readOnly) return;
            const code = event.dataTransfer.getData(MODULE_DRAG);
            const module = modules.find((item) => item.code === code);
            if (module) {
              event.preventDefault();
              if (onAddModule) onAddModule(module);
              else commit(addStep(plan, newStepDraft(module)));
            }
          }}
        >
          <svg className="flow-edges" aria-hidden="true">
            {plan.edges.map((edge) => {
              const from = position(edge.from, nodeIds.indexOf(edge.from));
              const to = position(edge.to, nodeIds.indexOf(edge.to));
              return (
                <line
                  key={edge.key}
                  data-edge-key={edge.key}
                  x1={from.x + 180}
                  y1={from.y + 44}
                  x2={to.x}
                  y2={to.y + 44}
                />
              );
            })}
          </svg>
          {[
            ...plan.steps.map((step) => ({ key: step.key, kind: 'Step' as const })),
            ...plan.gateways.map((gateway) => ({ key: gateway.key, kind: 'Gateway' as const })),
          ].map((node, index) => {
            const { key } = node;
            const style = { left: position(key, index).x, top: position(key, index).y };
            if (node.kind === 'Step') {
              const step = stepsByKey.get(key);
              if (!step) return null;
              const display = step.title?.trim() || moduleName(step.module);
              return (
                <article
                  key={key}
                  className="flow-node flow-step"
                  style={style}
                  data-node-key={key}
                >
                  <div className="flow-node-head">
                    <span className="flow-node-num">{plan.steps.indexOf(step) + 1}</span>
                    <div className="flow-node-title">
                      <h4 data-testid="step-name">{display}</h4>
                      <p className="small muted">{moduleName(step.module)}</p>
                    </div>
                  </div>
                  <div className="flow-node-actions">
                    <button
                      type="button"
                      aria-label={`Edit details ${key}`}
                      onClick={() => setSelectedKey(key)}
                    >
                      Details
                    </button>
                    {!readOnly && (
                      <>
                        <label>
                          <span className="sr-only">Connect from {key}</span>
                          <select
                            aria-label={`Connect from ${key}`}
                            value=""
                            onChange={(event) => {
                              if (event.target.value)
                                commit(connect(plan, key, event.target.value));
                            }}
                          >
                            <option value="">Connect to…</option>
                            {nodeIds
                              .filter((candidate) => candidate !== key)
                              .map((candidate) => (
                                <option key={candidate} value={candidate}>
                                  {candidate}
                                </option>
                              ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          aria-label="Remove node"
                          onClick={() => commit(removeNode(plan, key))}
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            }
            const gateway = gatewaysByKey.get(key);
            if (!gateway) return null;
            return (
              <article
                key={key}
                className="flow-node flow-gateway"
                style={style}
                data-node-key={key}
              >
                <div className="flow-gateway-title">
                  <Icon name="route" size={16} />
                  <b>{gatewayName(gateway.kind)}</b>
                </div>
                <div className="flow-node-actions">
                  <button
                    type="button"
                    aria-label={`Edit gateway ${key}`}
                    onClick={() => setGatewayKey(key)}
                  >
                    Details
                  </button>
                  {!readOnly && (
                    <>
                      <label>
                        <span className="sr-only">Connect from {key}</span>
                        <select
                          aria-label={`Connect from ${key}`}
                          value=""
                          onChange={(event) => {
                            if (event.target.value)
                              commit(connect(plan, key, event.target.value));
                          }}
                        >
                          <option value="">Connect to…</option>
                          {nodeIds
                            .filter((candidate) => candidate !== key)
                            .map((candidate) => (
                              <option key={candidate} value={candidate}>
                                {candidate}
                              </option>
                            ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        aria-label="Remove node"
                        onClick={() => commit(removeNode(plan, key))}
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
          {plan.edges.map((edge) => (
            <span
              key={`label-${edge.key}`}
              className="flow-edge-label"
              style={{
                left: (position(edge.from, 0).x + position(edge.to, 0).x) / 2 + 40,
                top: (position(edge.from, 0).y + position(edge.to, 0).y) / 2 + 20,
              }}
            >
              {edge.branchKey ?? ''}
              {!readOnly && (
                <>
                  <select
                    aria-label={`Rewire ${edge.key}`}
                    value={edge.to}
                    onChange={(event) => {
                      if (event.target.value) commit(rewire(plan, edge.key, event.target.value));
                    }}
                  >
                    {nodeIds
                      .filter((candidate) => candidate !== edge.from)
                      .map((candidate) => (
                        <option key={candidate} value={candidate}>
                          {candidate}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    aria-label={`Insert on edge ${edge.from} to ${edge.to}`}
                    onClick={() => {
                      const module = modules.find((item) => item.offered);
                      if (module)
                        commit(insertNodeOnEdge(plan, edge.key, 'after', newStepDraft(module)));
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      const code = event.dataTransfer.getData(MODULE_DRAG);
                      const module = modules.find((item) => item.code === code);
                      if (!module) return;
                      event.preventDefault();
                      commit(insertNodeOnEdge(plan, edge.key, 'after', newStepDraft(module)));
                    }}
                  >
                    Insert here
                  </button>
                  <button
                    type="button"
                    aria-label={`Edit condition ${edge.from} to ${edge.to}`}
                    onClick={() => setConditionEdge(edge.key)}
                  >
                    Edit condition
                  </button>
                </>
              )}
            </span>
          ))}
          {plan.steps.length === 0 && plan.gateways.length === 0 && (
            <p className="drop">Drag a module here or press Add step.</p>
          )}
        </section>
        {view === 'List' && (
          <section className="flow-list" aria-label="Workflow List">
            {groups.map((group) => (
              <div key={group.label} className="flow-group">
                <h4>{group.label}</h4>
                <ul>
                  {group.nodes.map((nodeKey) => {
                    const step = stepsByKey.get(nodeKey);
                    const gateway = gatewaysByKey.get(nodeKey);
                    const incoming = plan.edges.filter((edge) => edge.to === nodeKey);
                    return (
                      <li key={nodeKey}>
                        <b>
                          {step
                            ? step.title?.trim() || moduleName(step.module)
                            : gateway
                              ? gatewayName(gateway.kind)
                              : nodeKey}
                        </b>
                        {incoming.length > 0 && (
                          <span className="dependency-chips">
                            Depends on:{' '}
                            {incoming.map((edge) => (
                              <span key={edge.key} className="chip">
                                {edge.from}
                                {!readOnly && (
                                  <button
                                    type="button"
                                    aria-label={`Remove dependency ${edge.from} to ${nodeKey}`}
                                    onClick={() => commit(removeEdge(plan, edge.key))}
                                  >
                                    Remove
                                  </button>
                                )}
                              </span>
                            ))}
                          </span>
                        )}
                        {!readOnly && (
                          <select
                            aria-label={`Add dependency to ${nodeKey}`}
                            value=""
                            onChange={(event) => {
                              if (event.target.value)
                                commit(connect(plan, event.target.value, nodeKey));
                            }}
                          >
                            <option value="">Add dependency…</option>
                            {nodeIds
                              .filter(
                                (candidate) =>
                                  candidate !== nodeKey &&
                                  !incoming.some((edge) => edge.from === candidate),
                              )
                              .map((candidate) => (
                                <option key={candidate} value={candidate}>
                                  {candidate}
                                </option>
                              ))}
                          </select>
                        )}
                        {step && (
                          <button
                            type="button"
                            aria-label={`Details ${nodeKey}`}
                            onClick={() => setSelectedKey(nodeKey)}
                          >
                            Details
                          </button>
                        )}
                        {gateway && (
                          <button
                            type="button"
                            aria-label={`Gateway details ${nodeKey}`}
                            onClick={() => setGatewayKey(nodeKey)}
                          >
                            Details
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        )}
      </div>
      {groups.length > 0 && (
        <p className="sr-only" aria-live="polite">
          {groups.map((group) => `${group.label}: ${group.nodes.length}`).join('; ')}
        </p>
      )}
      <StepDetailOverlay
        plan={plan}
        stepKey={selectedKey}
        modules={modules}
        readOnly={readOnly}
        onChange={commit}
        onClose={() => setSelectedKey(null)}
      />
      <GatewayEditor
        plan={plan}
        gatewayKey={gatewayKey}
        readOnly={readOnly}
        onChange={commit}
        onClose={() => setGatewayKey(null)}
      />
      <ConditionEditor
        plan={plan}
        edgeKey={conditionEdge}
        catalogue={catalogue}
        readOnly={readOnly}
        onChange={commit}
        onClose={() => setConditionEdge(null)}
      />
    </div>
  );
}
