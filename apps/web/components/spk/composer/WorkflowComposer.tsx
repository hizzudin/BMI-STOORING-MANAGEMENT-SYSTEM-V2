'use client';

import {
  JUNCTION_KINDS,
  ROLES,
  type ComposerModule,
  type ConditionField,
  type JunctionKind,
  type JunctionMode,
  type NextUnlock,
  type Role,
  type SpkDetailWorkflow,
  type WorkflowDecision,
} from '@bmi/shared';
import { useMemo, useState, type DragEvent } from 'react';
import { Button } from '../../kit/Button';
import { ConditionBuilder } from './ConditionBuilder';
import {
  addAfterNode,
  addGateway,
  addStartStep,
  connect,
  emptyPlan,
  gatewayFromKind,
  insertStepOnEdge,
  layoutPositions,
  readinessGroups,
  removeEdge,
  removeNode,
  rewire,
  changeGatewayKind,
  setStepJoinMode,
  setStepSplitMode,
  updateEdge,
  updateGateway,
  updateStep,
  validatePlan,
  type ComposerPlanDraft,
  type EdgeDraft,
  type GatewayDraft,
  type NodePosition,
} from './model';
import { GatewayDialog, type GatewayDialogResult } from './GatewayDialog';
import { DecideDialog, type DecideResult } from './DecideDialog';

type View = 'Flow' | 'List';

const roleOptions = ROLES as readonly Role[];
const nextOptions: readonly NextUnlock[] = ['On_Submit', 'After_Verified'];
const modeOptions: readonly JunctionMode[] = ['AND', 'XOR', 'OR'];
const kindOptions = JUNCTION_KINDS as readonly JunctionKind[];

const kindLabel = (kind: JunctionKind) => kind.replace('_', ' ');

/**
 * TASK-319/DEC-184: the CreateSPK workflow composer. The plan is the one source of truth for
 * Flow and List; both views edit that plan and share Undo/Redo. Layout and this UI's selection are
 * never persisted.
 */
export function WorkflowComposer({
  plan,
  modules,
  conditionFields,
  readOnly = false,
  runtime,
  onDecide,
  onDecided,
  onChange,
}: {
  plan: ComposerPlanDraft;
  modules: readonly ComposerModule[];
  conditionFields: readonly ConditionField[];
  readOnly?: boolean;
  /** TASK-319 after-run state from the existing SpkDetail.workflow read model. */
  runtime?: SpkDetailWorkflow;
  onDecide?: (decision: WorkflowDecision, branchKeys: string[]) => Promise<DecideResult>;
  onDecided?: () => void;
  onChange: (plan: ComposerPlanDraft) => void;
}) {
  const [view, setView] = useState<View>('Flow');
  const [undo, setUndo] = useState<ComposerPlanDraft[]>([]);
  const [redo, setRedo] = useState<ComposerPlanDraft[]>([]);
  const [layout, setLayout] = useState<Record<string, NodePosition>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [overlayFor, setOverlayFor] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [addModule, setAddModule] = useState(modules[0]?.code ?? '');
  const [gatewayKind, setGatewayKindChoice] = useState<JunctionKind>('And_Split');
  const [connectFrom, setConnectFrom] = useState('');
  const [connectTo, setConnectTo] = useState('');
  const [gatewayDialog, setGatewayDialog] = useState<{
    key: string | null;
    gateway: GatewayDraft;
  } | null>(null);
  const [dragModuleCode, setDragModuleCode] = useState<string | null>(null);
  const [filter, setFilter] = useState('All');
  const [rowOrder, setRowOrder] = useState<Record<number, string[]>>({});
  const [draggedRow, setDraggedRow] = useState<{ key: string; level: number } | null>(null);
  const [dependencyEditor, setDependencyEditor] = useState<{
    nodeKey: string;
    side: 'in' | 'out';
  } | null>(null);
  const [dependencyTarget, setDependencyTarget] = useState('');
  const [deciding, setDeciding] = useState<WorkflowDecision | null>(null);

  const positions = useMemo(() => ({ ...layoutPositions(plan), ...layout }), [plan, layout]);
  const violations = useMemo(() => validatePlan(plan, conditionFields), [plan, conditionFields]);
  const allNodes = useMemo(
    () => [...plan.steps.map((step) => step.key), ...plan.gateways.map((gateway) => gateway.key)],
    [plan],
  );
  const nameOf = (key: string) => {
    const step = plan.steps.find((one) => one.key === key);
    if (step) return step.title?.trim() || step.module;
    const gateway = plan.gateways.find((one) => one.key === key);
    return gateway ? kindLabel(gateway.kind) : key;
  };
  const moduleOf = (code: string) => modules.find((one) => one.code === code);
  const addModuleValue = moduleOf(addModule) ?? modules[0];

  const apply = (next: ComposerPlanDraft, announcement: string) => {
    if (readOnly) return;
    setUndo((stack) => [...stack, plan]);
    setRedo([]);
    onChange(next);
    setMessage(announcement);
  };
  const doUndo = () => {
    const previous = undo[undo.length - 1];
    if (!previous) return;
    setUndo((stack) => stack.slice(0, -1));
    setRedo((stack) => [...stack, plan]);
    onChange(previous);
    setMessage('Undone.');
  };
  const doRedo = () => {
    const next = redo[redo.length - 1];
    if (!next) return;
    setRedo((stack) => stack.slice(0, -1));
    setUndo((stack) => [...stack, plan]);
    onChange(next);
    setMessage('Redone.');
  };
  const choose = (key: string) => {
    setSelected(key);
    setOverlayFor(key);
  };
  const addStep = (module: ComposerModule | undefined, after: string | null = null) => {
    if (!module) return;
    apply(
      after === null ? addStartStep(plan, module) : addAfterNode(plan, module, after),
      after === null ? `Added ${module.name}.` : `Added ${module.name} after ${nameOf(after)}.`,
    );
  };
  const dropOnCanvas = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragModuleCode(null);
    if (readOnly) return;
    const code = event.dataTransfer.getData('application/x-bmi-module');
    addStep(modules.find((one) => one.code === code));
  };
  const dropOnEdge = (event: DragEvent<HTMLElement>, edge: EdgeDraft) => {
    event.preventDefault();
    event.stopPropagation();
    setDragModuleCode(null);
    if (readOnly) return;
    const code = event.dataTransfer.getData('application/x-bmi-module');
    const module = modules.find((one) => one.code === code);
    if (module) apply(insertStepOnEdge(plan, module, edge.key), `Inserted ${module.name}.`);
  };
  const addNewGateway = () => {
    if (readOnly) return;
    setGatewayDialog({ key: null, gateway: gatewayFromKind(gatewayKind) });
  };
  const saveGateway = (result: GatewayDialogResult) => {
    if (!gatewayDialog) return;
    if (gatewayDialog.key === null) {
      let next = addGateway(plan, result.kind);
      const added = next.gateways[next.gateways.length - 1];
      if (added) {
        next = updateGateway(next, added.key, {
          splitDeciderRole: result.splitDeciderRole,
          splitDefaultBranchKey: result.splitDefaultBranchKey,
        });
        apply(next, `Added ${kindLabel(result.kind)}.`);
        setSelected(added.key);
        setOverlayFor(added.key);
      }
    } else {
      const key = gatewayDialog.key;
      let next = changeGatewayKind(plan, key, result.kind);
      for (const branch of result.branches) {
        next = updateEdge(next, branch.edgeKey, {
          branchKey: branch.branchKey.trim() || null,
          condition: branch.condition,
          isDefault: branch.isDefault,
        });
      }
      next = updateGateway(next, key, {
        splitDeciderRole: result.splitDeciderRole,
        splitDefaultBranchKey: result.splitDefaultBranchKey,
      });
      apply(next, 'Gateway saved.');
    }
    setGatewayDialog(null);
  };
  const doConnect = () => {
    if (readOnly || !connectFrom || !connectTo) return;
    const result = connect(plan, connectFrom, connectTo);
    if (result.violation) return setMessage(result.violation.message);
    apply(result.plan, `Connected ${nameOf(connectFrom)} to ${nameOf(connectTo)}.`);
  };
  const move = (key: string, dx: number, dy: number) => {
    if (readOnly) return;
    const current = positions[key] ?? { x: 0, y: 0 };
    setLayout((all) => ({ ...all, [key]: { x: current.x + dx, y: current.y + dy } }));
    setMessage(`Moved ${nameOf(key)}.`);
  };

  const edgeLabel = (edge: EdgeDraft) =>
    `${nameOf(edge.from)} → ${nameOf(edge.to)}${edge.branchKey ? ` · branch ${edge.branchKey}` : ''}${edge.isDefault ? ' · default' : ''}${edge.condition ? ' · condition' : ''}`;
  const runtimeDecision = (key: string): WorkflowDecision | undefined => {
    if (!runtime) return undefined;
    const [kind, rawId] = key.split(':');
    const id = Number(rawId);
    return runtime.decisions.find(
      (decision) =>
        decision.ownerKind === (kind === 'Gateway' ? 'Gateway' : 'Step') && decision.ownerId === id,
    );
  };
  const runtimeEdge = (edge: EdgeDraft) =>
    runtime?.edges.find(
      (saved) =>
        saved.fromKey === edge.from &&
        saved.toKey === edge.to &&
        saved.branchKey === edge.branchKey,
    );
  const runtimeEdgeText = (edge: EdgeDraft) => {
    const saved = runtimeEdge(edge);
    if (!runtime || !saved) return '';
    const state =
      saved.active === true ? 'Active' : saved.active === false ? 'Not taken' : 'Not evaluated';
    const result =
      saved.conditionResult === true
        ? ' · condition true'
        : saved.conditionResult === false
          ? ' · condition false'
          : ' · condition not evaluated';
    return ` · ${state}${result}`;
  };
  const runtimeGatewayStatus = (key: string) =>
    runtime?.gateways.find((gateway) => gateway.key === key)?.status;
  const runtimeDecisionButton = (key: string) => {
    const decision = runtimeDecision(key);
    if (!decision) return null;
    const canDecide =
      decision.status === 'Held' &&
      decision.allowedActions.includes('decide') &&
      onDecide !== undefined;
    return (
      <div className="composer-runtime-decision">
        <span className="small">
          {decision.mode} split · {decision.status === 'Held' ? 'Needs_Decision' : decision.status}{' '}
          · source {decision.source ?? 'none'}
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

  const settingsOf = (key: string) => {
    const step = plan.steps.find((one) => one.key === key);
    if (step) {
      const module = moduleOf(step.module);
      const outgoing = plan.edges.filter((edge) => edge.from === key);
      const incoming = plan.edges.filter((edge) => edge.to === key);
      const conditional = outgoing.length >= 2 && step.splitMode !== 'AND';
      return (
        <div className="composer-settings" data-testid="detail-overlay">
          <h4>{step.title?.trim() || module?.name || step.module} settings</h4>
          <label>
            Title
            <input
              className="input"
              value={step.title ?? ''}
              disabled={readOnly}
              placeholder={module?.name ?? step.module}
              onChange={(event) =>
                apply(
                  updateStep(plan, key, { title: event.target.value.trim() || null }),
                  `Title updated for ${nameOf(key)}.`,
                )
              }
            />
          </label>
          <fieldset>
            <legend>Executor roles</legend>
            {(module?.executorRoles ?? []).map((role) => (
              <label key={role}>
                <input
                  type="checkbox"
                  checked={step.executorRoles.includes(role)}
                  disabled={readOnly}
                  onChange={(event) => {
                    const next = event.target.checked
                      ? [...step.executorRoles, role]
                      : step.executorRoles.filter((one) => one !== role);
                    apply(
                      updateStep(plan, key, { executorRoles: next }),
                      `Executor roles updated.`,
                    );
                  }}
                />
                {role}
              </label>
            ))}
          </fieldset>
          <label>
            Verified by
            <select
              className="input"
              value={step.verifierRole}
              disabled={readOnly}
              onChange={(event) =>
                apply(
                  updateStep(plan, key, {
                    verifierRole: event.target.value as 'Planner' | 'System_Admin',
                  }),
                  'Verifier updated.',
                )
              }
            >
              <option value="Planner">Planner</option>
              <option value="System_Admin">System Admin</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={step.isOptional}
              disabled={readOnly}
              onChange={(event) =>
                apply(
                  updateStep(plan, key, { isOptional: event.target.checked }),
                  'Optional updated.',
                )
              }
            />
            Optional
          </label>
          <label>
            Instructions / notes
            <textarea
              className="input"
              rows={2}
              value={step.instructions ?? ''}
              disabled={readOnly}
              onChange={(event) =>
                apply(
                  updateStep(plan, key, { instructions: event.target.value.trim() || null }),
                  'Instructions updated.',
                )
              }
            />
          </label>
          {outgoing.length > 0 && (
            <label>
              Next step opens
              <select
                className="input"
                value={step.nextUnlock}
                disabled={readOnly}
                onChange={(event) =>
                  apply(
                    updateStep(plan, key, { nextUnlock: event.target.value as NextUnlock }),
                    'Next step opens updated.',
                  )
                }
              >
                {nextOptions.map((option) => (
                  <option key={option} value={option}>
                    {option === 'On_Submit' ? 'On Submit' : 'After Verified'}
                  </option>
                ))}
              </select>
            </label>
          )}
          {incoming.length >= 2 && (
            <label>
              Join mode
              <select
                className="input"
                value={step.joinMode}
                disabled={readOnly}
                onChange={(event) =>
                  apply(
                    setStepJoinMode(plan, key, event.target.value as JunctionMode),
                    'Join mode updated.',
                  )
                }
              >
                {modeOptions.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </select>
            </label>
          )}
          {outgoing.length >= 2 && (
            <label>
              Split mode
              <select
                className="input"
                value={step.splitMode}
                disabled={readOnly}
                onChange={(event) =>
                  apply(
                    setStepSplitMode(plan, key, event.target.value as JunctionMode),
                    'Split mode updated.',
                  )
                }
              >
                {modeOptions.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </select>
            </label>
          )}
          {conditional && (
            <GatewayBranchSettings
              plan={plan}
              nodeKey={key}
              readOnly={readOnly}
              deciderRole={step.splitDeciderRole}
              defaultBranchKey={step.splitDefaultBranchKey}
              conditionFields={conditionFields}
              apply={apply}
            />
          )}
        </div>
      );
    }
    const gateway = plan.gateways.find((one) => one.key === key);
    if (!gateway) return null;
    return (
      <div className="composer-settings" data-testid="detail-overlay">
        <h4>{kindLabel(gateway.kind)} settings</h4>
        <p className="small">
          {gateway.kind} ·{' '}
          {gateway.splitDeciderRole ? `decider ${gateway.splitDeciderRole}` : 'no decider'} ·
          default {gateway.splitDefaultBranchKey ?? 'none'}
        </p>
        <Button disabled={readOnly} onClick={() => setGatewayDialog({ key, gateway })}>
          Edit gateway…
        </Button>
      </div>
    );
  };

  const nodeCard = (key: string) => {
    const step = plan.steps.find((one) => one.key === key);
    const gateway = plan.gateways.find((one) => one.key === key);
    const outgoing = plan.edges.filter((edge) => edge.from === key);
    const incoming = plan.edges.filter((edge) => edge.to === key);
    const name = step
      ? step.title?.trim() || moduleOf(step.module)?.name || step.module
      : gateway
        ? kindLabel(gateway.kind)
        : key;
    const badges = [
      step && incoming.length === 0 ? 'START' : '',
      step?.verifierRole === 'Planner' ? 'VERIFY FIRST' : '',
      step?.isOptional ? 'OPTIONAL' : '',
      step && incoming.length >= 2 ? `JOIN ${step.joinMode}` : '',
      step && outgoing.length >= 2 ? `SPLIT ${step.splitMode}` : '',
    ].filter(Boolean);
    const activeBranches = outgoing
      .filter((edge) => runtimeEdge(edge)?.active === true)
      .map((edge) => edge.branchKey)
      .filter(Boolean);
    const notTakenBranches = outgoing
      .filter((edge) => runtimeEdge(edge)?.active === false)
      .map((edge) => edge.branchKey)
      .filter(Boolean);
    return (
      <li
        key={key}
        className={`composer-node card white${dragModuleCode ? ' is-drop-target' : ''}`}
        style={{
          position: 'absolute',
          left: positions[key]?.x ?? 0,
          top: positions[key]?.y ?? 0,
          width: 210,
        }}
        data-node-key={key}
        onMouseLeave={(event) => {
          if (!event.currentTarget.contains(document.activeElement)) {
            setOverlayFor((current) => (current === key ? null : current));
          }
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setOverlayFor((current) => (current === key ? null : current));
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && overlayFor === key) {
            event.stopPropagation();
            setOverlayFor(null);
            event.currentTarget.querySelector<HTMLElement>('.composer-node-title')?.focus();
          }
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (readOnly) return;
          const code = event.dataTransfer.getData('application/x-bmi-module');
          addStep(
            modules.find((one) => one.code === code),
            key,
          );
        }}
      >
        <button
          type="button"
          className="composer-node-title"
          aria-expanded={overlayFor === key}
          onClick={() => choose(key)}
          onMouseEnter={() => setOverlayFor(key)}
          onFocus={() => choose(key)}
        >
          <b data-testid={step ? 'step-name' : undefined}>{name}</b>
          <span className="small muted">{step ? step.module : gateway ? gateway.kind : ''}</span>
          <span className="small">{badges.join(' · ') || 'STEP'}</span>
          {runtime && key.startsWith('Gateway:') && (
            <span className="small">status {runtimeGatewayStatus(key) ?? 'Unknown'}</span>
          )}
          {activeBranches.length > 0 && (
            <span className="small">Active: {activeBranches.join(', ')}</span>
          )}
          {notTakenBranches.length > 0 && (
            <span className="small">Not taken: {notTakenBranches.join(', ')}</span>
          )}
        </button>
        {runtime && runtimeDecisionButton(key)}
        {selected === key && (
          <div className="composer-node-actions">
            <select
              aria-label={`Module to add after ${name}`}
              className="input"
              value={addModule}
              disabled={readOnly}
              onChange={(event) => setAddModule(event.target.value)}
            >
              {modules.map((module) => (
                <option key={module.code} value={module.code}>
                  {module.name}
                </option>
              ))}
            </select>
            <Button disabled={readOnly} onClick={() => addStep(addModuleValue, key)}>
              Add after
            </Button>
            <Button disabled={readOnly} onClick={() => move(key, -20, 0)}>
              Move left
            </Button>
            <Button disabled={readOnly} onClick={() => move(key, 20, 0)}>
              Move right
            </Button>
            <Button
              disabled={readOnly}
              onClick={() => {
                const next = removeNode(plan, key);
                apply(next, `Removed ${name}.`);
                setSelected(null);
                setOverlayFor(null);
              }}
            >
              Remove
            </Button>
          </div>
        )}
        {overlayFor === key && (
          <div
            className="composer-overlay card white"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                setOverlayFor(null);
              }
            }}
            style={{
              position: 'absolute',
              zIndex: 20,
              width: 300,
              left: (positions[key]?.x ?? 0) > 480 ? 'auto' : '220px',
              right: (positions[key]?.x ?? 0) > 480 ? '220px' : 'auto',
              top: (positions[key]?.y ?? 0) > 280 ? 'auto' : '0px',
              bottom: (positions[key]?.y ?? 0) > 280 ? '0px' : 'auto',
            }}
          >
            {settingsOf(key)}
          </div>
        )}
      </li>
    );
  };

  const visibleKeys = (keys: readonly string[]) =>
    keys.filter((nodeKey) => {
      if (filter === 'All' || filter === 'My steps') return true;
      if (filter === 'Verify first') {
        return plan.steps.some((step) => step.key === nodeKey && step.verifierRole === 'Planner');
      }
      return plan.steps.some((step) => step.key === nodeKey && step.module === filter);
    });
  const orderedRowKeys = (level: number, keys: readonly string[]) => {
    const visible = visibleKeys(keys);
    const order = rowOrder[level];
    if (!order) return visible;
    return [
      ...order.filter((nodeKey) => visible.includes(nodeKey)),
      ...visible.filter((nodeKey) => !order.includes(nodeKey)),
    ];
  };
  const reorderRow = (level: number, keys: readonly string[], fromKey: string, toKey: string) => {
    const current = orderedRowKeys(level, keys);
    if (fromKey === toKey) return;
    const from = current.indexOf(fromKey);
    const to = current.indexOf(toKey);
    if (from < 0 || to < 0) return;
    const next = current.filter((nodeKey) => nodeKey !== fromKey);
    next.splice(to, 0, fromKey);
    setRowOrder((all) => ({ ...all, [level]: next }));
    setMessage(`Moved ${nameOf(fromKey)} within its readiness group. Display order only.`);
  };
  const addDependency = (nodeKey: string, side: 'in' | 'out') => {
    if (!dependencyTarget || readOnly) return;
    const from = side === 'in' ? dependencyTarget : nodeKey;
    const to = side === 'in' ? nodeKey : dependencyTarget;
    const result = connect(plan, from, to);
    if (result.violation) return setMessage(result.violation.message);
    apply(result.plan, `Connected ${nameOf(from)} to ${nameOf(to)}.`);
    setDependencyTarget('');
  };

  return (
    <div className="workflow-composer" aria-label="Workflow composer">
      <div className="composer-toolbar">
        <div role="group" aria-label="Composer view">
          {(['Flow', 'List'] as const).map((one) => (
            <Button key={one} aria-pressed={view === one} onClick={() => setView(one)}>
              {one}
            </Button>
          ))}
        </div>
        <Button disabled={readOnly || undo.length === 0} onClick={doUndo}>
          Undo
        </Button>
        <Button disabled={readOnly || redo.length === 0} onClick={doRedo}>
          Redo
        </Button>
        <Button
          disabled={readOnly}
          onClick={() => {
            setLayout({});
            setMessage('Auto-layout applied; dependencies are unchanged.');
          }}
        >
          Auto-layout
        </Button>
        <label>
          Gateway kind
          <select
            className="input"
            value={gatewayKind}
            disabled={readOnly}
            onChange={(event) => setGatewayKindChoice(event.target.value as JunctionKind)}
          >
            {kindOptions.map((kind) => (
              <option key={kind} value={kind}>
                {kindLabel(kind)}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={readOnly} onClick={addNewGateway}>
          Add gateway
        </Button>
      </div>
      <p className="sr-only" aria-live="polite" data-testid="composer-live">
        {message}
      </p>

      <div className="composer-palette" aria-label="Steps palette">
        <strong>Steps</strong>
        {!readOnly &&
          modules
            .filter((module) => module.offered)
            .map((module) => (
              <button
                key={module.code}
                type="button"
                className="composer-palette-card"
                aria-label={`Add step: ${module.name}`}
                draggable
                onDragStart={(event) => {
                  setDragModuleCode(module.code);
                  event.dataTransfer.setData('application/x-bmi-module', module.code);
                  event.dataTransfer.effectAllowed = 'copy';
                }}
                onDragEnd={() => setDragModuleCode(null)}
                onClick={() => addStep(module)}
              >
                {module.name}
              </button>
            ))}
        <label>
          After
          <select
            aria-label="Add after node"
            className="input"
            value={selected ?? ''}
            disabled={readOnly}
            onChange={(event) => setSelected(event.target.value || null)}
          >
            <option value="">— start step —</option>
            {allNodes.map((key) => (
              <option key={key} value={key}>
                {nameOf(key)}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={readOnly} onClick={() => addStep(addModuleValue, selected)}>
          Add after…
        </Button>
      </div>

      {view === 'Flow' ? (
        <>
          {plan.steps.length === 0 && plan.gateways.length === 0 && (
            <p className="composer-empty">
              Drop a module here or use the palette to add a start step.
            </p>
          )}
          {dragModuleCode && (
            <p className="composer-drag-preview" role="status">
              Drop {modules.find((one) => one.code === dragModuleCode)?.name ?? dragModuleCode} on
              the canvas or an arrow to add it. Esc cancels.
            </p>
          )}
          <ul
            aria-label="Steps"
            className={`composer-canvas${dragModuleCode ? ' is-drop-target' : ''}`}
            data-testid="flow-canvas"
            onKeyDown={(event) => {
              if (event.key === 'Escape') setDragModuleCode(null);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={dropOnCanvas}
            style={{ position: 'relative', minHeight: 360, marginTop: 16, listStyle: 'none' }}
          >
            {allNodes.map(nodeCard)}
          </ul>
        </>
      ) : (
        <div className="composer-list" data-testid="list-view">
          <div className="composer-list-controls">
            <label>
              Filter
              <select
                className="input"
                aria-label="Filter rows"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                {['All', 'My steps', 'Verify first', ...modules.map((module) => module.code)].map(
                  (option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ),
                )}
              </select>
            </label>
            <span className="small muted">Group by: readiness level</span>
          </div>
          {readinessGroups(plan).map((group) => {
            const visible = orderedRowKeys(group.level, group.keys);
            return (
              <section key={group.level} aria-label={group.label}>
                <h4>{group.label}</h4>
                <ul>
                  {visible.map((key, index) => {
                    const incoming = plan.edges.filter((edge) => edge.to === key);
                    const outgoing = plan.edges.filter((edge) => edge.from === key);
                    const step = plan.steps.find((one) => one.key === key);
                    const badges = [
                      step && incoming.length === 0 ? 'START' : '',
                      step?.verifierRole === 'Planner' ? 'VERIFY FIRST' : '',
                      step?.isOptional ? 'OPTIONAL' : '',
                      step && incoming.length >= 2 ? `JOIN ${step.joinMode}` : '',
                      step && outgoing.length >= 2 ? `SPLIT ${step.splitMode}` : '',
                    ].filter(Boolean);
                    return (
                      <li
                        key={key}
                        className={`composer-row card white${draggedRow?.key === key ? ' is-dragging' : ''}`}
                        draggable={!readOnly}
                        onDragStart={(event) => {
                          if (readOnly) return;
                          setDraggedRow({ key, level: group.level });
                          event.dataTransfer.setData('application/x-bmi-row', key);
                          event.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragEnd={() => setDraggedRow(null)}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault();
                          if (readOnly || !draggedRow) return;
                          if (draggedRow.level !== group.level) {
                            setMessage('Rows move only within their own readiness group.');
                            setDraggedRow(null);
                            return;
                          }
                          reorderRow(group.level, group.keys, draggedRow.key, key);
                          setDraggedRow(null);
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => choose(key)}
                          aria-expanded={overlayFor === key}
                          onMouseEnter={() => setOverlayFor(key)}
                          onFocus={() => choose(key)}
                        >
                          <b>{nameOf(key)}</b>
                          <span className="small muted">
                            {' '}
                            {key.startsWith('Gateway:') ? 'Gateway' : (step?.module ?? 'Step')}
                            {step && outgoing.length === 0 ? ' · FINAL STEP' : ''}
                          </span>
                          <span className="small">{badges.join(' · ')}</span>
                        </button>
                        <div className="composer-chips">
                          <span className="small">
                            Opens when:{' '}
                            {incoming.length === 0
                              ? '— none · start step'
                              : incoming.map((edge) => (
                                  <span key={edge.key} className="chip">
                                    {nameOf(edge.from)}
                                    {edge.branchKey ? ` · ${edge.branchKey}` : ''}
                                    <button
                                      type="button"
                                      aria-label={`Remove dependency ${nameOf(edge.from)} to ${nameOf(key)}`}
                                      disabled={readOnly}
                                      onClick={() =>
                                        apply(removeEdge(plan, edge.key), 'Dependency removed.')
                                      }
                                    >
                                      ×
                                    </button>
                                  </span>
                                ))}
                            <button
                              type="button"
                              aria-label={`Add predecessor to ${nameOf(key)}`}
                              disabled={readOnly}
                              onClick={() => {
                                setSelected(key);
                                setDependencyEditor({ nodeKey: key, side: 'in' });
                                setDependencyTarget('');
                              }}
                            >
                              ＋
                            </button>
                          </span>
                          <span className="small">
                            Feeds into:{' '}
                            {outgoing.length === 0
                              ? 'End/Completion'
                              : outgoing.map((edge) => (
                                  <span key={edge.key} className="chip">
                                    {nameOf(edge.to)}
                                    <button
                                      type="button"
                                      aria-label={`Remove dependency ${nameOf(key)} to ${nameOf(edge.to)}`}
                                      disabled={readOnly}
                                      onClick={() =>
                                        apply(removeEdge(plan, edge.key), 'Dependency removed.')
                                      }
                                    >
                                      ×
                                    </button>
                                  </span>
                                ))}
                            <button
                              type="button"
                              aria-label={`Add successor to ${nameOf(key)}`}
                              disabled={readOnly}
                              onClick={() => {
                                setSelected(key);
                                setDependencyEditor({ nodeKey: key, side: 'out' });
                                setDependencyTarget('');
                              }}
                            >
                              ＋
                            </button>
                          </span>
                        </div>
                        {selected === key && (
                          <div className="composer-row-actions">
                            <select
                              className="input"
                              aria-label={`Next step opens for ${nameOf(key)}`}
                              value={step?.nextUnlock ?? 'On_Submit'}
                              disabled={readOnly || !step || outgoing.length === 0}
                              onChange={(event) =>
                                apply(
                                  updateStep(plan, key, {
                                    nextUnlock: event.target.value as NextUnlock,
                                  }),
                                  'Next step opens updated.',
                                )
                              }
                            >
                              <option value="On_Submit">ON SUBMIT</option>
                              <option value="After_Verified">VERIFY FIRST</option>
                            </select>
                            <Button
                              disabled={readOnly || index === 0}
                              onClick={() => {
                                const before = visible[index - 1];
                                if (before) reorderRow(group.level, group.keys, key, before);
                              }}
                            >
                              Move row up
                            </Button>
                            <Button
                              disabled={readOnly || index === visible.length - 1}
                              onClick={() => {
                                const after = visible[index + 1];
                                if (after) reorderRow(group.level, group.keys, key, after);
                              }}
                            >
                              Move row down
                            </Button>
                            <Button
                              disabled={readOnly}
                              onClick={() => {
                                const next = removeNode(plan, key);
                                apply(next, `Removed ${nameOf(key)}.`);
                                setSelected(null);
                                setOverlayFor(null);
                              }}
                            >
                              Remove
                            </Button>
                          </div>
                        )}
                        {dependencyEditor?.nodeKey === key && selected === key && (
                          <div className="composer-dependency-editor">
                            <strong>
                              {dependencyEditor.side === 'in' ? 'Add predecessor' : 'Add successor'}
                            </strong>
                            <select
                              className="input"
                              aria-label="Dependency target"
                              value={dependencyTarget}
                              disabled={readOnly}
                              onChange={(event) => setDependencyTarget(event.target.value)}
                            >
                              <option value="">Choose…</option>
                              {allNodes
                                .filter(
                                  (other) =>
                                    other !== key &&
                                    !(dependencyEditor.side === 'in'
                                      ? incoming.some((edge) => edge.from === other)
                                      : outgoing.some((edge) => edge.to === other)),
                                )
                                .map((other) => (
                                  <option key={other} value={other}>
                                    {nameOf(other)}
                                  </option>
                                ))}
                            </select>
                            <Button
                              disabled={readOnly || !dependencyTarget}
                              onClick={() => addDependency(key, dependencyEditor.side)}
                            >
                              Add dependency
                            </Button>
                          </div>
                        )}
                        {overlayFor === key && (
                          <div
                            className="composer-overlay card white"
                            onKeyDown={(event) => {
                              if (event.key === 'Escape') {
                                event.stopPropagation();
                                setOverlayFor(null);
                              }
                            }}
                            style={{ position: 'relative', zIndex: 20 }}
                          >
                            {settingsOf(key)}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <div className="composer-connections">
        <label>
          Source
          <select
            className="input"
            value={connectFrom}
            disabled={readOnly}
            onChange={(event) => setConnectFrom(event.target.value)}
          >
            <option value="">Choose source…</option>
            {allNodes.map((key) => (
              <option key={key} value={key}>
                {nameOf(key)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Target
          <select
            className="input"
            value={connectTo}
            disabled={readOnly}
            onChange={(event) => setConnectTo(event.target.value)}
          >
            <option value="">Choose target…</option>
            {allNodes.map((key) => (
              <option key={key} value={key}>
                {nameOf(key)}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={readOnly || !connectFrom || !connectTo} onClick={doConnect}>
          Connect to…
        </Button>
        <ul aria-label="Workflow edges">
          {plan.edges.map((edge) => (
            <li
              key={edge.key}
              className={dragModuleCode ? 'is-drop-target' : undefined}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => dropOnEdge(event, edge)}
            >
              <span>
                {edgeLabel(edge)}
                {runtimeEdgeText(edge)}
              </span>
              <select
                className="input"
                aria-label={`Rewire target for ${edgeLabel(edge)}`}
                value=""
                disabled={readOnly}
                onChange={(event) => {
                  const target = event.target.value;
                  if (!target) return;
                  const result = rewire(plan, edge.key, 'to', target);
                  if (result.violation) return setMessage(result.violation.message);
                  apply(result.plan, `Rewired ${nameOf(edge.from)} to ${nameOf(target)}.`);
                }}
              >
                <option value="">Rewire target…</option>
                {allNodes
                  .filter((nodeKey) => nodeKey !== edge.to)
                  .map((nodeKey) => (
                    <option key={nodeKey} value={nodeKey}>
                      {nameOf(nodeKey)}
                    </option>
                  ))}
              </select>
              <select
                className="input"
                aria-label={`Rewire source for ${edgeLabel(edge)}`}
                value=""
                disabled={readOnly}
                onChange={(event) => {
                  const source = event.target.value;
                  if (!source) return;
                  const result = rewire(plan, edge.key, 'from', source);
                  if (result.violation) return setMessage(result.violation.message);
                  apply(result.plan, `Rewired the edge to start at ${nameOf(source)}.`);
                }}
              >
                <option value="">Rewire source…</option>
                {allNodes
                  .filter((nodeKey) => nodeKey !== edge.from)
                  .map((nodeKey) => (
                    <option key={nodeKey} value={nodeKey}>
                      {nameOf(nodeKey)}
                    </option>
                  ))}
              </select>
              <Button
                disabled={readOnly}
                onClick={() => apply(removeEdge(plan, edge.key), 'Edge removed.')}
              >
                Remove edge
              </Button>
            </li>
          ))}
        </ul>
      </div>

      {deciding && onDecide && (
        <DecideDialog
          decision={deciding}
          onCancel={() => setDeciding(null)}
          onConfirm={async (branchKeys) => {
            const outcome = await onDecide(deciding, branchKeys);
            if (outcome.ok) onDecided?.();
            return outcome;
          }}
        />
      )}

      {gatewayDialog && (
        <GatewayDialog
          gateway={gatewayDialog.gateway}
          outgoing={
            gatewayDialog.key === null
              ? []
              : plan.edges.filter((edge) => edge.from === gatewayDialog.key)
          }
          fields={conditionFields}
          onSave={saveGateway}
          onClose={() => setGatewayDialog(null)}
        />
      )}

      {violations.length > 0 && (
        <div aria-live="polite" data-testid="composer-violations">
          <strong>Plan checks</strong>
          <ul>
            {violations.map((violation, index) => (
              <li key={`${violation.code}-${index}`}>{violation.message}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function GatewayBranchSettings({
  plan,
  nodeKey,
  readOnly,
  deciderRole,
  defaultBranchKey,
  conditionFields,
  apply,
}: {
  plan: ComposerPlanDraft;
  nodeKey: string;
  readOnly: boolean;
  deciderRole: Role | null;
  defaultBranchKey: string | null;
  conditionFields: readonly ConditionField[];
  apply: (next: ComposerPlanDraft, message: string) => void;
}) {
  const outgoing = plan.edges.filter((edge) => edge.from === nodeKey);
  const step = plan.steps.find((one) => one.key === nodeKey);
  return (
    <>
      <label>
        Decider role
        <select
          className="input"
          value={deciderRole ?? 'Planner'}
          disabled={readOnly}
          onChange={(event) =>
            apply(
              step
                ? updateStep(plan, nodeKey, { splitDeciderRole: event.target.value as Role })
                : updateGateway(plan, nodeKey, { splitDeciderRole: event.target.value as Role }),
              'Decider role updated.',
            )
          }
        >
          {roleOptions.map((role) => (
            <option key={role} value={role}>
              {role === 'Planner' ? 'Planner or System Admin' : role.replace('_', ' ')}
            </option>
          ))}
        </select>
      </label>
      <label>
        Default branch
        <select
          className="input"
          value={defaultBranchKey ?? ''}
          disabled={readOnly}
          onChange={(event) => {
            let next = plan;
            for (const edge of outgoing) {
              next = updateEdge(next, edge.key, {
                isDefault: edge.branchKey === event.target.value,
              });
            }
            apply(next, 'Default branch updated.');
          }}
        >
          <option value="">— none —</option>
          {outgoing.map((edge) => (
            <option key={edge.key} value={edge.branchKey ?? ''}>
              {edge.branchKey ?? edge.to}
            </option>
          ))}
        </select>
      </label>
      {outgoing.map((edge) => (
        <div key={edge.key} className="composer-branch">
          <label>
            Branch key
            <input
              className="input"
              value={edge.branchKey ?? ''}
              disabled={readOnly}
              onChange={(event) =>
                apply(
                  updateEdge(plan, edge.key, { branchKey: event.target.value.trim() || null }),
                  'Branch key updated.',
                )
              }
            />
          </label>
          <ConditionBuilder
            fields={conditionFields}
            value={edge.condition}
            readOnly={readOnly}
            label={`Condition for ${edge.branchKey ?? edge.to}`}
            onChange={(condition) =>
              apply(updateEdge(plan, edge.key, { condition }), 'Condition updated.')
            }
          />
        </div>
      ))}
    </>
  );
}

export const newComposerPlan = () => emptyPlan();
