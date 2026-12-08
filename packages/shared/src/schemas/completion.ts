import { z } from 'zod';
import { ASG_STATUSES, ATTACHMENT_TYPES, SPK_CATEGORIES, SPK_STATUSES } from '../enums/index.js';
import { APPROVAL_REVIEW_ACTIONS, ApprovalDecisionSchema } from './approvals.js';
import { StoredFileSchema } from './files.js';
import { PersonSchema } from './person.js';
import { SPK_PRIORITIES } from './spks.js';

/**
 * DEC-167 [S14], DEC-168: one part or service line of the completion review. Money and quantity are
 * decimal strings (NUMERIC); the web formats them. `step` is the module name of the line's step.
 * `source` is a label, not a module code (REQ-REG-006 static check): Part Purchase reads with a space.
 */
export const CompletionLineSchema = z.object({
  item: z.string(),
  source: z.enum(['Warehouse', 'Part Purchase', 'Internal', 'External']),
  quantity: z.string(),
  unit: z.string().nullable(),
  price: z.string(),
  total: z.string(),
  step: z.string(),
});
export type CompletionLine = z.infer<typeof CompletionLineSchema>;

/** DEC-167 [B2]: a review step with who submitted and verified it and when. */
export const CompletionReviewStepSchema = z.object({
  sequenceNo: z.number().int(),
  name: z.string(),
  status: z.enum(ASG_STATUSES),
  executedBy: PersonSchema.nullable(),
  submittedAt: z.string().nullable(),
  verifiedBy: PersonSchema.nullable(),
  verifiedAt: z.string().nullable(),
});
export type CompletionReviewStep = z.infer<typeof CompletionReviewStepSchema>;

/** DEC-167 [N3]: the files of one step, by slot, in the §9.1 order of attachment_t. */
export const CompletionEvidenceSchema = z.object({
  sequenceNo: z.number().int(),
  name: z.string(),
  slots: z.array(z.object({ slot: z.enum(ATTACHMENT_TYPES), files: z.array(StoredFileSchema) })),
});
export type CompletionEvidence = z.infer<typeof CompletionEvidenceSchema>;

/**
 * DEC-166, DEC-167: CompletionReview. It reads the SPK in any status, so a decided completion still
 * opens with its stamp and reason [B3]; `refusal` is the approve conflict sentence when the actor
 * may not decide now [N4].
 */
export const CompletionReviewSchema = z.object({
  spkId: z.number().int(),
  spkNumber: z.string(),
  priority: z.enum(SPK_PRIORITIES),
  title: z.string(),
  category: z.enum(SPK_CATEGORIES),
  description: z.string(),
  vehicle: z.object({
    id: z.number().int(),
    licensePlate: z.string(),
    className: z.string(),
    currentOdometer: z.number().int(),
  }),
  createdBy: PersonSchema,
  status: z.enum(SPK_STATUSES),
  version: z.number().int(),
  /** DEC-167 [C1]: a request newer than the last decision waits; a re-request is not decided. */
  waiting: z.boolean(),
  requestedBy: PersonSchema,
  requestedAt: z.string(),
  waitingSeconds: z.number().int(),
  steps: z.array(CompletionReviewStepSchema),
  lines: z.array(CompletionLineSchema),
  costs: z.object({
    parts: z.string(),
    services: z.string(),
    document: z.string(),
    stooring: z.string(),
    total: z.string(),
  }),
  evidence: z.array(CompletionEvidenceSchema),
  decision: ApprovalDecisionSchema.nullable(),
  refusal: z.string().nullable(),
  allowedActions: z.array(z.enum(APPROVAL_REVIEW_ACTIONS)),
});
export type CompletionReview = z.infer<typeof CompletionReviewSchema>;

export const CompletionReviewResponseSchema = z.object({ review: CompletionReviewSchema });
export type CompletionReviewResponse = z.infer<typeof CompletionReviewResponseSchema>;
