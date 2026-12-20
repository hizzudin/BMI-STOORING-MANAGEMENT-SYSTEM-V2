import { z } from 'zod';
import {
  GATEWAY_STATUSES,
  JUNCTION_KINDS,
  JUNCTION_MODES,
  NEXT_UNLOCK_OPTIONS,
  ROLES,
} from '../enums/index.js';
import { ComposerStepSchema } from '../registry/composer.js';

// TASK-318 (DEC-183, DEC-198): the DAG plan input and the read-only plan rows.

const stepKey = z.string().trim().min(1).max(80);
const branchKey = z.string().trim().min(1).max(40);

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

export const WorkflowViolationSchema = z.object({
  code: z.string(),
  message: z.string(),
  nodeKeys: z.array(z.string()).optional(),
  edgeKeys: z.array(z.string()).optional(),
});
export type WorkflowViolation = z.infer<typeof WorkflowViolationSchema>;
