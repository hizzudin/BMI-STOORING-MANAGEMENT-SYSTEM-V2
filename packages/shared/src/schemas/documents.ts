import { z } from 'zod';
import {
  ASG_STATUSES,
  ATTACHMENT_TYPES,
  JUNCTION_MODES,
  ROLES,
  SPK_CATEGORIES,
  SPK_SOURCES,
  SPK_STATUSES,
} from '../enums/index.js';
import { CompletionRowSchema } from '../registry/index.js';
import { PAUSE_REASONS } from './step-time.js';
import { SPK_PRIORITIES } from './spks.js';

/**
 * TASK-212 (DEC-171/DEC-172): the frozen SPK document model. It carries only what the one-page
 * document prints; the API builds it from the SPK rows and freezes it in `spk_documents` at completion.
 */

/** The template version; a future change adds a version and keeps version 1 for old snapshots. */
export const SPK_DOCUMENT_TEMPLATE_VERSION = 3;

/** Every template version the stored snapshots may carry (DEC-174 [B1]). */
export const SPK_DOCUMENT_TEMPLATE_VERSIONS = [1, 2, 3] as const;
export type SpkDocumentTemplateVersion = (typeof SPK_DOCUMENT_TEMPLATE_VERSIONS)[number];

/** DEC-172: the typed document action the policy computes (DEC-93), never a role name. */
export const SPK_DOCUMENT_ACTIONS = ['download'] as const;
export type SpkDocumentAction = (typeof SPK_DOCUMENT_ACTIONS)[number];

/** The cap header actions of DEC-171. */
export const DOCUMENT_CAP_ACTIONS = ['EXECUTED', 'VERIFIED', 'APPROVED'] as const;
export type DocumentCapAction = (typeof DOCUMENT_CAP_ACTIONS)[number];

/** DEC-171: one BMI system cap. The middle signature area is empty; the footer names the person. */
export const DocumentCapSchema = z.object({
  action: z.enum(DOCUMENT_CAP_ACTIONS),
  /** "Creation", "Step 2" or "Completion". */
  context: z.string().min(1).max(40),
  name: z.string().min(1),
  nip: z.string().nullable(),
  role: z.enum(ROLES).nullable(),
  /** C2: a cap whose action has no stamped time prints `—`, never a fabricated `1970-01-01`. */
  at: z.string().nullable(),
  selfApproved: z.boolean().optional(),
  selfVerified: z.boolean().optional(),
});
export type DocumentCap = z.infer<typeof DocumentCapSchema>;

/** The creator line of the summary. */
export const DocumentPersonSchema = z.object({
  name: z.string().min(1),
  role: z.enum(ROLES).nullable(),
  nip: z.string().nullable(),
});
export type DocumentPerson = z.infer<typeof DocumentPersonSchema>;

/** One pause of a step, with its reason; the times are ISO 8601 with an offset. */
export const DocumentPauseSchema = z.object({
  at: z.string(),
  reason: z.enum(PAUSE_REASONS),
  note: z.string().nullable(),
});
export type DocumentPause = z.infer<typeof DocumentPauseSchema>;

/** DEC-33/REQ-SPKD-007: an attachment printed as text only (never the photo itself). */
export const DocumentFileSchema = z.object({
  name: z.string().min(1),
  type: z.enum(ATTACHMENT_TYPES),
  uploadedBy: z.string().min(1),
  at: z.string(),
});
export type DocumentFile = z.infer<typeof DocumentFileSchema>;

/** The per-step money, decimal strings; null prints "—" (the line is not known yet). */
export const DocumentStepCostsSchema = z.object({
  parts: z.string().nullable(),
  services: z.string().nullable(),
  stooring: z.string().nullable(),
  document: z.string().nullable(),
  total: z.string(),
});
export type DocumentStepCosts = z.infer<typeof DocumentStepCostsSchema>;

/** The execution-time cells of one step (AC-SPKD-008, DEC-171); the template formats them. */
export const DocumentStepTimesSchema = z.object({
  workingSeconds: z.number().int().min(0),
  waitingToStartSeconds: z.number().int().min(0),
  pausedSeconds: z.number().int().min(0),
  waitingVerificationSeconds: z.number().int().min(0),
  leadSeconds: z.number().int().min(0).nullable(),
  returns: z.number().int().min(0),
  /** The largest phase of the step; the template marks it "Longest" (AC-SPKD-008). */
  longestPhase: z.enum(['working', 'waitingToStart', 'paused', 'waitingVerification']).nullable(),
});
export type DocumentStepTimes = z.infer<typeof DocumentStepTimesSchema>;

/** One step of the document: its main block and the executor/verifier caps. */
export const DocumentStepSchema = z.object({
  sequenceNo: z.number().int().min(1),
  name: z.string().min(1),
  status: z.enum(ASG_STATUSES),
  tracksWorkTime: z.boolean(),
  openedAt: z.string().nullable(),
  startedAt: z.string().nullable(),
  submittedAt: z.string().nullable(),
  verifiedAt: z.string().nullable(),
  attemptNo: z.number().int().min(1),
  returnCount: z.number().int().min(0),
  pauses: z.array(DocumentPauseSchema),
  /** DEC-172: the module's completion rows, rendered in this step's block. */
  rows: z.array(CompletionRowSchema),
  files: z.array(DocumentFileSchema),
  costs: DocumentStepCostsSchema,
  times: DocumentStepTimesSchema,
  enteredLate: z.boolean(),
  inProgress: z.boolean(),
  executor: DocumentCapSchema.nullable(),
  verifier: DocumentCapSchema.nullable(),
});
export type DocumentStep = z.infer<typeof DocumentStepSchema>;

/** The header of the document. */
export const DocumentHeadSchema = z.object({
  number: z.string().min(1),
  title: z.string().min(1),
  category: z.enum(SPK_CATEGORIES),
  priority: z.enum(SPK_PRIORITIES),
  source: z.enum(SPK_SOURCES),
  reportReference: z.string().nullable(),
  status: z.enum(SPK_STATUSES),
  notFinal: z.boolean(),
});
export type DocumentHead = z.infer<typeof DocumentHeadSchema>;

/** The document's total money; the four cached costs and their sum. */
export const DocumentCostsSchema = z.object({
  parts: z.string().nullable(),
  services: z.string().nullable(),
  stooring: z.string().nullable(),
  document: z.string().nullable(),
  total: z.string(),
});
export type DocumentCosts = z.infer<typeof DocumentCostsSchema>;

/** A placement change of the Part Replacement snapshot (the Mechanic Action section). */
export const DocumentPlacementRowSchema = z.object({
  position: z.string().min(1),
  type: z.string().min(1),
  action: z.string().min(1),
  old: z.string().min(1),
  new: z.string().min(1),
  by: z.string().min(1),
  at: z.string(),
});
export type DocumentPlacementRow = z.infer<typeof DocumentPlacementRowSchema>;

export const DocumentPlacementSchema = z.object({
  rows: z.array(DocumentPlacementRowSchema),
  /** A black-and-white line drawing exists from the Part Replacement snapshot. */
  drawing: z.boolean(),
});
export type DocumentPlacement = z.infer<typeof DocumentPlacementSchema>;

/** The SPK's execution totals (AC-SPKD-008): total active = total working; lead separate. */
export const DocumentExecutionSchema = z.object({
  totalWorkingSeconds: z.number().int().min(0),
  totalPausedSeconds: z.number().int().min(0),
  totalWaitingSeconds: z.number().int().min(0),
  leadSeconds: z.number().int().min(0).nullable(),
  creationWaitSeconds: z.number().int().min(0).nullable(),
  completionWaitSeconds: z.number().int().min(0).nullable(),
});
export type DocumentExecution = z.infer<typeof DocumentExecutionSchema>;

/** The one frozen model the template renders; the checksum covers it with `checksum` omitted. */
export const SpkDocumentSchema = z.object({
  head: DocumentHeadSchema,
  creator: DocumentPersonSchema,
  createdAt: z.string(),
  vehicle: z.object({ licensePlate: z.string().min(1), className: z.string().min(1) }),
  description: z.string(),
  steps: z.array(DocumentStepSchema).min(1),
  costs: DocumentCostsSchema,
  execution: DocumentExecutionSchema,
  placement: DocumentPlacementSchema,
  /** The creation approver cap, above the steps; null prints "— (not approved yet)". */
  creationCap: DocumentCapSchema.nullable(),
  /** The completion approver cap, at the very bottom; null prints "— (not requested yet)". */
  completionCap: DocumentCapSchema.nullable(),
  /** The full SHA-256; the footer prints its first 8 uppercase hex; null until Completed. */
  checksum: z.string().nullable(),
  templateVersion: z.number().int().min(1),
});
export type SpkDocument = z.infer<typeof SpkDocumentSchema>;

/** DEC-173: one used part line of a step; never a price (the cost table carries the money). */
export const DocumentPartLineSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    qty: z.string().trim().min(1).max(30),
  })
  .strict();
export type DocumentPartLine = z.infer<typeof DocumentPartLineSchema>;

/**
 * DEC-173/DEC-174: the version 2 step. It adds the work the module's creation section described,
 * the actual parts used, the notes of the step, the first action of a module without work time and
 * the placement (only the Part Replacement step) to the version 1 step. `template_version` 2 selects it.
 */
export const DocumentStepSchemaV2 = DocumentStepSchema.extend({
  /** The module's creation-schema labels with only the step's `step_config.details` values. */
  work: z.array(CompletionRowSchema),
  /** The actual part lines of the step (name and quantity, never a price). */
  parts: z.array(DocumentPartLineSchema),
  /** The pause/return/verify notes of the step, only when present. */
  notes: z.array(z.string().trim().min(1).max(500)),
  /** The first save/action of a module without work time; null never becomes a fabricated start. */
  firstActionAt: z.string().nullable(),
  /** The stooring area of a Mobilisasi step (TASK-405); null prints "—". */
  stooringArea: z.string().nullable(),
  /** The placement snapshot rows + drawing, only on the step that carries one. */
  placement: DocumentPlacementSchema.nullable(),
});
export type DocumentStepV2 = z.infer<typeof DocumentStepSchemaV2>;

/** The version 2 frozen model: the placement is per step and the summary drops the creation approver. */
export const SpkDocumentSchemaV2 = SpkDocumentSchema.omit({
  steps: true,
  placement: true,
  templateVersion: true,
}).extend({
  steps: z.array(DocumentStepSchemaV2).min(1),
  /** DEC-175: the last Completion/Request_Completion time; the pending cap and wait read it. */
  completionRequestedAt: z.string().nullable(),
  templateVersion: z.literal(2),
});
export type SpkDocumentV2 = z.infer<typeof SpkDocumentSchemaV2>;

/** TASK-318, DEC-193: the step Title frozen as its display name (`COALESCE(title, module name)`). */
export const DocumentStepSchemaV3 = DocumentStepSchemaV2.extend({
  title: z.string().trim().min(1),
  label: z.string().trim().min(1),
});
export type DocumentStepV3 = z.infer<typeof DocumentStepSchemaV3>;

/** One gateway or evaluated split decision of the v3 Workflow decisions section. */
export const DocumentWorkflowDecisionSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  mode: z.enum(JUNCTION_MODES),
  direction: z.enum(['Split', 'Join']),
  status: z.enum(['Locked', 'Pending', 'Needs_Decision', 'Done']),
  activeBranchKeys: z.array(z.string()),
  notTakenBranchKeys: z.array(z.string()),
  decider: z.object({ name: z.string().min(1), role: z.enum(ROLES).nullable() }).nullable(),
  decidedAt: z.string().nullable(),
  source: z.enum(['Auto', 'Manual', 'Default']).nullable(),
});
export type DocumentWorkflowDecision = z.infer<typeof DocumentWorkflowDecisionSchema>;

/** TASK-318, DEC-193: v2 plus each step's display Title and the Workflow decisions snapshot. */
export const SpkDocumentSchemaV3 = SpkDocumentSchemaV2.omit({
  steps: true,
  templateVersion: true,
}).extend({
  steps: z.array(DocumentStepSchemaV3).min(1),
  workflowDecisions: z.array(DocumentWorkflowDecisionSchema),
  templateVersion: z.literal(3),
});
export type SpkDocumentV3 = z.infer<typeof SpkDocumentSchemaV3>;

/** DEC-174 [B1]: the stored `template_version` selects the schema, parser and renderer. */
export function documentSchemaFor(
  version: number,
): typeof SpkDocumentSchema | typeof SpkDocumentSchemaV2 | typeof SpkDocumentSchemaV3 {
  if (version === 1) return SpkDocumentSchema;
  if (version === 2) return SpkDocumentSchemaV2;
  if (version === 3) return SpkDocumentSchemaV3;
  throw new Error(`Unknown SPK document template version ${version}.`);
}

export function parseStoredDocument(
  snapshot: unknown,
  version: number,
): SpkDocument | SpkDocumentV2 | SpkDocumentV3 {
  if (version === 1) return SpkDocumentSchema.parse(snapshot);
  if (version === 2) return SpkDocumentSchemaV2.parse(snapshot);
  if (version === 3) return SpkDocumentSchemaV3.parse(snapshot);
  throw new Error(`Unknown SPK document template version ${version}.`);
}

/** GET /spks/:id/document: the rendered HTML and the small metadata beside it. */
export const SpkDocumentResponseSchema = z.object({
  document: z.object({
    spkNumber: z.string().min(1),
    title: z.string().min(1),
    /** NFR-03: the SPK row version the screen shows; the PDF request sends it back. */
    version: z.number().int().positive(),
    notFinal: z.boolean(),
    checksum: z.string().nullable(),
    templateVersion: z.number().int(),
    html: z.string(),
    allowedActions: z.array(z.enum(SPK_DOCUMENT_ACTIONS)),
  }),
});
export type SpkDocumentResponse = z.infer<typeof SpkDocumentResponseSchema>;

/** NFR-03: the PDF request carries the version and checksum the screen showed. */
export const SpkDocumentPdfRequestSchema = z.strictObject({
  version: z.number().int().positive(),
  /** The full checksum of a final document; null before Completed. */
  checksum: z.string().nullable(),
});
export type SpkDocumentPdfRequest = z.infer<typeof SpkDocumentPdfRequestSchema>;

/** DEC-172 [S10]: the status-tagged PDF answer of the POST and the status route. */
export const SPK_DOCUMENT_PDF_STATUSES = ['ready', 'rendering', 'queued', 'failed'] as const;
export type SpkDocumentPdfStatus = (typeof SPK_DOCUMENT_PDF_STATUSES)[number];

export const SpkDocumentPdfResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ready'), jobId: z.string().min(1), url: z.string().min(1) }),
  z.object({ status: z.literal('rendering'), jobId: z.string().min(1) }),
  z.object({ status: z.literal('queued'), jobId: z.string().min(1) }),
  z.object({ status: z.literal('failed'), jobId: z.string().min(1), error: z.string().min(1) }),
]);
export type SpkDocumentPdfResponse = z.infer<typeof SpkDocumentPdfResponseSchema>;
