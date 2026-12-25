import {
  startFromPreset,
  type ComposerModule,
  type ComposerStep,
  type SpkPreset,
} from '@bmi/shared';
import {
  connect,
  newStepDraft,
  normalizePlan,
  type ComposerPlan,
  type ComposerStepDraft,
} from './model';

/**
 * TASK-319 DEC-202/R25: applying a preset always produces a stored-order linear chain.
 * The preset remains the source of steps; the composer adds only client keys and plan defaults.
 */
export function linearPresetPlan(
  preset: SpkPreset,
  modules: readonly ComposerModule[],
): ComposerPlan {
  const copied = startFromPreset(preset, modules).steps;
  const steps: ComposerStepDraft[] = copied.map((step, index) => ({
    ...newStepDraft(
      { code: step.module, executorRoles: step.executorRoles },
      `preset-step-${index + 1}`,
    ),
    executorRoles: [...step.executorRoles],
    verifierRole: step.verifierRole,
    isOptional: step.isOptional,
    options: { ...step.options },
    details: { ...step.details },
  }));
  let plan = normalizePlan({ steps, gateways: [], edges: [] });
  for (let index = 0; index < steps.length - 1; index += 1) {
    const from = steps[index];
    const to = steps[index + 1];
    if (from && to) plan = connect(plan, from.key, to.key);
  }
  return plan;
}

/** Rebuild the linear chain produced by the ordered composer while it is still the CreateSPK UI. */
export function linearPlanFromSteps(steps: readonly ComposerStep[]): ComposerPlan {
  const drafts: ComposerStepDraft[] = steps.map((step, index) => ({
    ...newStepDraft({ code: step.module, executorRoles: step.executorRoles }, `step-${index + 1}`),
    executorRoles: [...step.executorRoles],
    verifierRole: step.verifierRole,
    isOptional: step.isOptional,
    options: { ...step.options },
    details: { ...step.details },
  }));
  let plan = normalizePlan({ steps: drafts, gateways: [], edges: [] });
  for (let index = 0; index < drafts.length - 1; index += 1) {
    const from = drafts[index];
    const to = drafts[index + 1];
    if (from && to) plan = connect(plan, from.key, to.key);
  }
  return plan;
}

/** R25/AC-REG-006: Save as preset is offered only for one linear chain without gateways/branches. */
export function isLinearPlan(plan: ComposerPlan): boolean {
  if (plan.gateways.length > 0) return false;
  if (plan.steps.some((step) => step.splitMode !== 'AND' || step.joinMode !== 'AND')) return false;
  if (
    plan.edges.some((edge) => edge.branchKey !== null || edge.condition !== null || edge.isDefault)
  ) {
    return false;
  }
  if (plan.steps.length === 0) return plan.edges.length === 0;
  return plan.edges.length === plan.steps.length - 1;
}
