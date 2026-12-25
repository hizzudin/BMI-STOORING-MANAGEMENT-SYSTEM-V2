'use client';

import {
  JUNCTION_MODES,
  NEXT_UNLOCK_OPTIONS,
  type ComposerModule,
  type ComposerStep,
  type JunctionMode,
  type NextUnlock,
  type Role,
} from '@bmi/shared';
import { setSplitMode, setStepField, type ComposerPlan } from './model';
import { StepCard } from '../StepCard';

/**
 * TASK-319 §5.44 step detail surface. Task 5 keeps this overlay independent so Task 6 can add
 * gateway-specific fields and the existing ordered StepCard can be removed only after the
 * overlay preserves every field it edits.
 */
export function StepDetailOverlay({
  plan,
  stepKey,
  modules,
  readOnly,
  onChange,
  onClose,
}: {
  plan: ComposerPlan;
  stepKey: string | null;
  modules: readonly ComposerModule[];
  readOnly: boolean;
  onChange: (plan: ComposerPlan) => void;
  onClose: () => void;
}) {
  const step = plan.steps.find((candidate) => candidate.key === stepKey);
  if (!step) return null;
  const moduleName =
    modules.find((candidate) => candidate.code === step.module)?.name ?? step.module;
  const incoming = plan.edges.filter((edge) => edge.to === step.key);
  const outgoing = plan.edges.filter((edge) => edge.from === step.key);
  const update = (patch: Parameters<typeof setStepField>[2]) =>
    onChange(setStepField(plan, step.key, patch));
  const composerStep: ComposerStep = {
    module: step.module,
    executorRoles: step.executorRoles,
    verifierRole: step.verifierRole,
    isOptional: step.isOptional,
    options: step.options,
    details: step.details,
  };

  return (
    <div
      className="overlay-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="step-detail-overlay card white"
        role="dialog"
        aria-modal="true"
        aria-labelledby="step-detail-title"
      >
        <header className="row">
          <div className="grow">
            <p className="small muted">Step details</p>
            <h3 id="step-detail-title">{step.title?.trim() || moduleName}</h3>
          </div>
          <button type="button" aria-label="Close step details" onClick={onClose}>
            Close
          </button>
        </header>
        <div className="field">
          <label htmlFor="step-title">Step title</label>
          <input
            id="step-title"
            className="input"
            value={step.title ?? ''}
            disabled={readOnly}
            maxLength={150}
            onChange={(event) => update({ title: event.target.value || null })}
          />
        </div>
        <StepCard
          stepKey={step.key}
          step={composerStep}
          module={modules.find((candidate) => candidate.code === step.module)}
          number={plan.steps.indexOf(step) + 1}
          count={plan.steps.length}
          readOnly={readOnly}
          onChange={(changed) =>
            update({
              module: changed.module,
              executorRoles: changed.executorRoles,
              verifierRole: changed.verifierRole,
              isOptional: changed.isOptional,
              options: changed.options,
              details: changed.details,
            })
          }
          onMove={() => undefined}
          onRemove={() => undefined}
          onDragStart={() => undefined}
          onDragEnd={() => undefined}
          hideOptional={Boolean((step as unknown as { shared?: unknown }).shared)}
        />
        <div className="field">
          <label htmlFor="step-instructions">Instructions</label>
          <textarea
            id="step-instructions"
            className="input"
            rows={3}
            value={step.instructions ?? ''}
            disabled={readOnly}
            maxLength={4000}
            onChange={(event) => update({ instructions: event.target.value || null })}
          />
        </div>
        <div className="field">
          <label htmlFor="step-next-unlock">Next unlock</label>
          <select
            id="step-next-unlock"
            className="input"
            value={step.nextUnlock}
            disabled={readOnly}
            onChange={(event) => update({ nextUnlock: event.target.value as NextUnlock })}
          >
            {NEXT_UNLOCK_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option === 'After_Verified' ? 'After verified' : 'On submit'}
              </option>
            ))}
          </select>
        </div>
        {incoming.length >= 2 && (
          <div className="field">
            <label htmlFor="step-join-mode">Join mode</label>
            <select
              id="step-join-mode"
              className="input"
              value={step.joinMode}
              disabled={readOnly}
              onChange={(event) => update({ joinMode: event.target.value as JunctionMode })}
            >
              {JUNCTION_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </select>
          </div>
        )}
        {outgoing.length >= 2 && (
          <div className="field">
            <label htmlFor="step-split-mode">Split mode</label>
            <select
              id="step-split-mode"
              className="input"
              value={step.splitMode}
              disabled={readOnly}
              onChange={(event) =>
                onChange(setSplitMode(plan, step.key, event.target.value as JunctionMode))
              }
            >
              {JUNCTION_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </select>
          </div>
        )}
        {outgoing.length >= 2 && step.splitMode !== 'AND' && (
          <>
            <div className="field">
              <label htmlFor="step-split-decider">Split decider role</label>
              <select
                id="step-split-decider"
                className="input"
                value={step.splitDeciderRole ?? 'Planner'}
                disabled={readOnly}
                onChange={(event) => update({ splitDeciderRole: event.target.value as Role })}
              >
                <option value="Planner">Planner</option>
                <option value="System_Admin">System Admin</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="step-default-branch">Default branch</label>
              <select
                id="step-default-branch"
                className="input"
                value={step.splitDefaultBranchKey ?? ''}
                disabled={readOnly}
                onChange={(event) => update({ splitDefaultBranchKey: event.target.value || null })}
              >
                <option value="">None</option>
                {outgoing.map((edge) => (
                  <option key={edge.key} value={edge.branchKey ?? ''}>
                    {edge.branchKey ?? edge.to}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        <footer className="row">
          <span className="grow" />
          <button type="button" onClick={onClose}>
            Done
          </button>
        </footer>
      </section>
    </div>
  );
}
