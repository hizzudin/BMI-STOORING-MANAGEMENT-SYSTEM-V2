import { z } from 'zod';
import {
  GATEWAY_STATUSES,
  JUNCTION_KINDS,
  JUNCTION_MODES,
  NEXT_UNLOCK_OPTIONS,
  ROLES,
  SPK_STATUSES,
} from '../enums/index.js';
import { ComposerStepSchema } from '../registry/composer.js';
import { CONDITION_FIELD_TYPES, CONDITION_PROVIDERS } from '../workflow/conditions.js';

// TASK-318 (DEC-183, DEC-198): the DAG plan input and the read-only plan rows.

const stepKey = z.string().trim().min(1).max(80);
const branchKey = z.string().trim().min(1).max(40);

/** TASK-319 DEC-203: read-only typed condition field catalogue sent by GET /spks/options. */
export const ConditionFieldOptionSchema = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum(CONDITION_FIELD_TYPES),
  unit: z.string().optional(),
  enumValues: z.array(z.string()).optional(),
  provider: z.enum(CONDITION_PROVIDERS),
});
export type ConditionFieldOption = z.infer<typeof ConditionFieldOptionSchema>;

export const SpkPlanStepSchema = ComposerStepSchema.extend({
  /** Client-side node key; required in explicit-DAG mode, optional for the legacy ordered list. */
  key: stepKey.optional(),
  title: z.string().trim().max(150).nullable().optional(),
  instructions: z.string().trim().max(4000).nullable().optional(),
  nextUnlock: z.enum(NEXT_UNLOCK_OPTIONS).optional(),
  joinMode: z.enum(JUNCTION_MODES).optional(),
  splitMode: z.enum(JUNCTION_MODES).optional(),
  splitDeciderRole: z.enum(ROLES).nullable().optional(),
  splitDefaultBranchKey: branchKey.nullable().optional(),
});
export type SpkPlanStep = z.infer<typeof SpkPlanStepSchema>;

export const GatewayInputSchema = z.strictObject({
  key: stepKey,
  kind: z.enum(JUNCTION_KINDS),
  splitDeciderRole: z.enum(ROLES).nullable().optional(),
  splitDefaultBranchKey: branchKey.nullable().optional(),
});
export type GatewayInput = z.infer<typeof GatewayInputSchema>;

export const EdgeInputSchema = z.strictObject({
  from: stepKey,
  to: stepKey,
  branchKey: branchKey.nullable().optional(),
  // The recursive expression is validated by the plan service (shared validateCondition) before
  // writing. Keeping it open here avoids an invalid recursive $ref in the generated OpenAPI.
  condition: z.unknown().nullable().optional(),
  isDefault: z.boolean().optional(),
});
export type EdgeInput = z.infer<typeof EdgeInputSchema>;

export const WorkflowGatewaySchema = z.object({
  id: z.number().int(),
  key: z.string(),
  kind: z.enum(JUNCTION_KINDS),
  status: z.enum(GATEWAY_STATUSES),
  splitDeciderRole: z.enum(ROLES).nullable(),
  splitDefaultBranchKey: z.string().nullable(),
});
export type WorkflowGateway = z.infer<typeof WorkflowGatewaySchema>;

export const WorkflowEdgeSchema = z.object({
  id: z.number().int(),
  fromKey: z.string(),
  toKey: z.string(),
  branchKey: z.string().nullable(),
  condition: z.unknown().nullable(),
  isDefault: z.boolean(),
  active: z.boolean().nullable(),
  conditionResult: z.boolean().nullable(),
});
export type WorkflowEdge = z.infer<typeof WorkflowEdgeSchema>;

export const SpkWorkflowSchema = z.object({
  gateways: z.array(WorkflowGatewaySchema),
  edges: z.array(WorkflowEdgeSchema),
});
export type SpkWorkflow = z.infer<typeof SpkWorkflowSchema>;

export const WorkflowActorSchema = z.object({
  name: z.string(),
  role: z.enum(ROLES).nullable(),
});
export type WorkflowActor = z.infer<typeof WorkflowActorSchema>;

export const WorkflowDecisionBranchSchema = z.object({
  branchKey: z.string(),
  toKey: z.string(),
  toTitle: z.string(),
  conditionResult: z.boolean().nullable(),
  active: z.boolean().nullable(),
  isDefault: z.boolean(),
});
export type WorkflowDecisionBranch = z.infer<typeof WorkflowDecisionBranchSchema>;

export const WorkflowDecisionSchema = z.object({
  id: z.number().int(),
  ownerKind: z.enum(['Step', 'Gateway']),
  ownerId: z.number().int(),
  nodeTitle: z.string(),
  mode: z.enum(JUNCTION_MODES),
  direction: z.enum(['Split']),
  status: z.enum(['Held', 'Decided']),
  deciderRole: z.enum(ROLES),
  defaultBranchKey: z.string().nullable(),
  decidedBy: WorkflowActorSchema.nullable(),
  decidedAt: z.string().nullable(),
  source: z.enum(['Auto', 'Manual', 'Default']).nullable(),
  activeBranchKeys: z.array(z.string()),
  conditionSnapshot: z.unknown(),
  branches: z.array(WorkflowDecisionBranchSchema),
  allowedActions: z.array(z.enum(['decide'])),
});
export type WorkflowDecision = z.infer<typeof WorkflowDecisionSchema>;

export const WorkflowEventViewSchema = z.object({
  id: z.number().int(),
  event: z.string(),
  nodeKind: z.enum(['Step', 'Gateway']),
  nodeId: z.number().int(),
  nodeTitle: z.string(),
  /** TASK-318: derived step label, for example 1a/1b; null on gateway events. */
  label: z.string().nullable().optional(),
  edgeId: z.number().int().nullable(),
  decisionId: z.number().int().nullable(),
  actor: WorkflowActorSchema.nullable(),
  at: z.string(),
  outcome: z.string().nullable(),
  source: z.string().nullable(),
  activeBranchKeys: z.array(z.string()),
  notTakenBranchKeys: z.array(z.string()),
  detail: z.record(z.string(), z.unknown()),
});
export type WorkflowEventView = z.infer<typeof WorkflowEventViewSchema>;

/** SpkDetail.workflow: raw graph rows plus the live decision read model and the frozen timeline. */
export const SpkDetailWorkflowSchema = SpkWorkflowSchema.extend({
  decisions: z.array(WorkflowDecisionSchema),
  events: z.array(WorkflowEventViewSchema),
});
export type SpkDetailWorkflow = z.infer<typeof SpkDetailWorkflowSchema>;

/** REQ-ENG-021: manual decision of a held XOR/OR split. */
export const SplitDecisionRequestSchema = z.strictObject({
  branchKeys: z.array(z.string().trim().min(1)).min(1),
});
export type SplitDecisionRequest = z.infer<typeof SplitDecisionRequestSchema>;

export const SplitDecisionResponseSchema = z.object({
  spk: z.object({
    id: z.number().int(),
    status: z.enum(SPK_STATUSES),
    version: z.number().int(),
  }),
  decision: WorkflowDecisionSchema,
});
export type SplitDecisionResponse = z.infer<typeof SplitDecisionResponseSchema>;

export const WorkflowViolationSchema = z.object({
  code: z.string(),
  message: z.string(),
  nodeKeys: z.array(z.string()).optional(),
  edgeKeys: z.array(z.string()).optional(),
});
export type WorkflowViolation = z.infer<typeof WorkflowViolationSchema>;
