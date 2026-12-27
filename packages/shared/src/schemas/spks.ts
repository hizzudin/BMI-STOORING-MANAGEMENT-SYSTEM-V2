import { z } from 'zod';
import {
  ASG_STATUSES,
  APPROVAL_ACTIONS,
  APPROVAL_STAGES,
  ATTACHMENT_TYPES,
  ROLES,
  SPK_CATEGORIES,
  SPK_SOURCES,
  SPK_STATUSES,
  VEHICLE_STATUSES,
} from '../enums/index.js';
import { ComposerModuleSchema, ComposerStepSchema } from '../registry/composer.js';
import { ConditionFieldSchema } from '../workflow/conditions.js';
import { StoredFileSchema } from './files.js';
import { PersonSchema } from './person.js';
import { PAUSE_REASONS, StepTimeEventViewSchema } from './step-time.js';
import { UNIT_KINDS } from './vehicle-classes.js';
import {
  EdgeInputSchema,
  GatewayInputSchema,
  SpkDetailWorkflowSchema,
  SpkPlanStepSchema,
  SpkWorkflowSchema,
} from './workflow.js';

/** REQ-SPK-015, DEC-92: the urgency label of an SPK; Normal is the default. */
export const SPK_PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'] as const;
export type SpkPriority = (typeof SPK_PRIORITIES)[number];

/** REQ-SPK-001, REQ-SPK-017, DEC-126: what may be done on one SPK (its `allowedActions`). */
export const SPK_ACTIONS = ['edit', 'submit', 'cancel', 'approverCancel'] as const;
export type SpkAction = (typeof SPK_ACTIONS)[number];

/** DEC-166, DEC-167: the completion card's actions, answered by the server (DEC-93 L3). */
export const COMPLETION_ACTIONS = ['request', 'approve', 'reject'] as const;
export type CompletionAction = (typeof COMPLETION_ACTIONS)[number];

/** DEC-166, DEC-167: the actor-dependent part of the completion block on the SPK detail. */
export const CompletionBlockSchema = z.object({
  /** C-18: the sentence that explains a disabled control; null when the actor sees no request. */
  refusal: z.string().nullable(),
  allowedActions: z.array(z.enum(COMPLETION_ACTIONS)),
});
export type CompletionBlock = z.infer<typeof CompletionBlockSchema>;

/** DEC-166: the completion request at the version on screen (NFR-03). */
export const CompletionRequestSchema = z.strictObject({ version: z.number().int().positive() });
export type CompletionRequest = z.infer<typeof CompletionRequestSchema>;

/** DEC-166: the SPK after the request; the page reloads the detail for its actions (REQ-IAM-014). */
export const CompletionRequestResponseSchema = z.object({
  spk: z.object({
    id: z.number().int(),
    status: z.enum(SPK_STATUSES),
    version: z.number().int(),
    completionRequestedAt: z.string().nullable(),
  }),
});
export type CompletionRequestResponse = z.infer<typeof CompletionRequestResponseSchema>;

/** DEC-145, DEC-152, DEC-154: what may be done on one step; the others come with their tasks. */
export const STEP_ACTIONS = [
  'submit',
  'start',
  'startEarlier',
  'pause',
  'resume',
  'correctTime',
  'verify',
  'return',
  'assign',
  'release',
] as const;
export type StepAction = (typeof STEP_ACTIONS)[number];

/** DEC-156: the step states a Planner or the System Admin may assign. */
export const ASSIGNABLE_STEP: readonly (typeof ASG_STATUSES)[number][] = [
  'Locked',
  'Open',
  'In_Progress',
];

export const SPKS_PAGE_ACTIONS = ['create'] as const;
export type SpksPageAction = (typeof SPKS_PAGE_ACTIONS)[number];

/**
 * REQ-SPK-017: a saved step as Create SPK reads it. The verifier is any role: the composer writes
 * Planner or System Admin, but a stored step is shown as it is.
 */
export const SpkStepSchema = ComposerStepSchema.extend({
  /** TASK-318: the canonical node key when a DAG plan is read. */
  key: z.string().optional(),
  sequenceNo: z.number().int().min(1),
  verifierRole: z.enum(ROLES),
  title: z.string().nullable().optional(),
  instructions: z.string().nullable().optional(),
  nextUnlock: z.string().optional(),
  joinMode: z.string().optional(),
  splitMode: z.string().optional(),
  splitDeciderRole: z.enum(ROLES).nullable().optional(),
  splitDefaultBranchKey: z.string().nullable().optional(),
  assignedTo: z.number().int().positive().nullable().optional(),
});
export type SpkStep = z.infer<typeof SpkStepSchema>;

/** §9.6 an SPK as Create SPK shows it, with its composed steps (TASK-207). */
export const SpkSchema = z.object({
  id: z.number().int(),
  spkNumber: z.string(),
  vehicle: z.object({ id: z.number().int(), licensePlate: z.string(), className: z.string() }),
  title: z.string(),
  category: z.enum(SPK_CATEGORIES),
  priority: z.enum(SPK_PRIORITIES),
  requiresDowntime: z.boolean(),
  description: z.string(),
  requestSource: z.enum(SPK_SOURCES),
  status: z.enum(SPK_STATUSES),
  stepCount: z.number().int(),
  /** REQ-SPK-017, DEC-159: the composed steps in order, 1 to n. */
  steps: z.array(SpkStepSchema),
  /** TASK-318: the saved graph (always sent by the API; optional on old in-memory fixtures). */
  workflow: SpkWorkflowSchema.optional(),
  /** REQ-ENG-004, DEC-163: the preset version the SPK started from; never followed. */
  presetId: z.number().int().nullable(),
  /** NFR-03: sent back with a save. */
  version: z.number().int(),
  allowedActions: z.array(z.enum(SPK_ACTIONS)),
});
export type Spk = z.infer<typeof SpkSchema>;

/** The SPK without its steps: SPKList rows and SPKDetail, which shows the steps on their own. */
export const SpkHeaderSchema = SpkSchema.omit({ steps: true, workflow: true });
export type SpkHeader = z.infer<typeof SpkHeaderSchema>;

export const SpkResponseSchema = z.object({ spk: SpkSchema });
export type SpkResponse = z.infer<typeof SpkResponseSchema>;

/** REQ-SPK-013: the vehicles Create SPK offers (never an Inactive one). */
export const SpkFormOptionsResponseSchema = z.object({
  vehicles: z.array(
    z.object({
      id: z.number().int(),
      licensePlate: z.string(),
      className: z.string(),
      status: z.enum(VEHICLE_STATUSES),
    }),
  ),
  allowedActions: z.array(z.enum(SPKS_PAGE_ACTIONS)),
  /** REQ-REG-002, DEC-159: every registry row in palette order; the palette shows the offered. */
  modules: z.array(ComposerModuleSchema),
  /** TASK-319/DEC-184: the typed core + module-declared condition catalogue for the builder. */
  conditionFields: z.array(ConditionFieldSchema).optional(),
  /** TASK-319: active named users with their single role for the optional step assignee. */
  assignees: z
    .array(z.object({ id: z.number().int(), name: z.string(), role: z.enum(ROLES) }))
    .optional(),
});
export type SpkFormOptionsResponse = z.infer<typeof SpkFormOptionsResponseSchema>;

const fields = {
  vehicleId: z.number({ error: 'Choose a vehicle.' }).int({ error: 'Choose a vehicle.' }),
  title: z
    .string()
    .trim()
    .min(1, { error: 'Enter a title.' })
    .max(150, { error: 'A title has at most 150 characters.' }),
  category: z.enum(SPK_CATEGORIES, { error: 'Choose a category.' }),
  priority: z.enum(SPK_PRIORITIES, { error: 'Choose an urgency.' }),
  requiresDowntime: z.boolean(),
  description: z.string().trim().min(1, { error: 'Enter a description.' }),
  /** REQ-SPK-017, DEC-159: the whole step list; at most 50 as an input bound (DEC-160 nit 4). */
  steps: z.array(SpkPlanStepSchema).max(50, { error: 'An SPK has at most 50 steps.' }).default([]),
  /** TASK-318: both graph arrays or neither; the service refuses half of a graph. */
  gateways: z.array(GatewayInputSchema).optional(),
  edges: z.array(EdgeInputSchema).optional(),
};

/** REQ-SPK-001, T1: the common fields of a new SPK (Save draft). */
export const SpkRequestSchema = z.object({
  ...fields,
  /** REQ-ENG-004, DEC-163: the preset version Start from preset used; null without one. */
  presetId: z.number().int().positive().nullable().default(null),
});
export type SpkRequest = z.infer<typeof SpkRequestSchema>;

/** C-15: Save draft again, with the version it was read at (NFR-03). */
export const SpkUpdateRequestSchema = z.object({
  ...fields,
  /** DEC-163: absent keeps the stored preset, null clears it. */
  presetId: z.number().int().positive().nullable().optional(),
  version: z.number().int(),
});
export type SpkUpdateRequest = z.infer<typeof SpkUpdateRequestSchema>;

/** REQ-SPK-010: the tabs of SPKList, in order. */
export const SPK_TABS = [
  'active',
  'mine',
  'draft',
  'pending',
  'rejected',
  'completed',
  'cancelled',
  'all',
] as const;
export type SpkTab = (typeof SPK_TABS)[number];

/** DEC-127: the page sizes SPKList offers; 20 is the default. */
export const SPK_PAGE_SIZES = [10, 20, 50, 100] as const;

/** REQ-SPK-010, DEC-127: tab, search, type and vehicle filters, and the page. */
export const SpkListQuerySchema = z.object({
  tab: z.enum(SPK_TABS).default('active'),
  search: z.string().trim().max(100).optional(),
  type: z.enum(SPK_CATEGORIES).optional(),
  vehicleId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((size) => (SPK_PAGE_SIZES as readonly number[]).includes(size), {
      error: 'Choose 10, 20, 50 or 100 per page.',
    })
    .default(20),
});
export type SpkListQuery = z.infer<typeof SpkListQuerySchema>;

/** REQ-SPK-010: one row of SPKList: the SPK, its current step and who it waits on. */
export const SpkListItemSchema = SpkHeaderSchema.extend({
  /** The first step that is not Verified or Skipped; null without steps or when all are done. */
  currentStep: z
    .object({
      sequenceNo: z.number().int(),
      name: z.string(),
      title: z.string().optional(),
      label: z.string().optional(),
      status: z.enum(ASG_STATUSES),
    })
    .nullable(),
  /** A person (role and name), a role, or "Approvers"; null when nothing is waited on. */
  waitingOn: z.string().nullable(),
});
export type SpkListItem = z.infer<typeof SpkListItemSchema>;

/** REQ-SPK-010: the count of each tab under the same search, type and vehicle filters. */
export const SpkTabCountsSchema = z.object(
  Object.fromEntries(SPK_TABS.map((tab) => [tab, z.number().int()])) as Record<SpkTab, z.ZodNumber>,
);
export type SpkTabCounts = z.infer<typeof SpkTabCountsSchema>;

export const PaginationSchema = z.object({
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
  totalPages: z.number().int(),
});
export type Pagination = z.infer<typeof PaginationSchema>;

/** REQ-SPK-010, DEC-127: one page of SPKs with the tab counts, the vehicle filter and Create. */
export const SpkListResponseSchema = z.object({
  items: z.array(SpkListItemSchema),
  tabCounts: SpkTabCountsSchema,
  pagination: PaginationSchema,
  /** The vehicles that have an SPK: the options of the vehicle filter. */
  vehicles: z.array(z.object({ id: z.number().int(), licensePlate: z.string() })),
  allowedActions: z.array(z.enum(SPKS_PAGE_ACTIONS)),
});
export type SpkListResponse = z.infer<typeof SpkListResponseSchema>;

/** T2 and T5: Submit for approval at the version on screen. */
/** T2, T5, DEC-160: Submit saves the fields and the steps, checks and submits in one transaction. */
export const SpkSubmitRequestSchema = SpkUpdateRequestSchema;
export type SpkSubmitRequest = z.infer<typeof SpkSubmitRequestSchema>;

/** T6, DEC-129: the creator cancels its Draft or Rejected SPK with a reason, at the version on screen. */
export const SpkCancelRequestSchema = z.object({
  version: z.number().int(),
  reason: z.string().trim().min(1, 'Give a reason to cancel.').max(500),
});
export type SpkCancelRequest = z.infer<typeof SpkCancelRequestSchema>;

/** T15, DEC-140: an Approver cancels an open SPK with a reason, at the version on screen. */
export const SpkApproverCancelRequestSchema = SpkCancelRequestSchema;
export type SpkApproverCancelRequest = SpkCancelRequest;

/** REQ-SPK-011, ui.md 7.5 StepCard: one step of the SPK. */
export const SpkDetailStepSchema = z.object({
  id: z.number().int(),
  sequenceNo: z.number().int(),
  /** TASK-318: derived start label (1a/1b) or the ordinary sequence number. */
  label: z.string().optional(),
  /** TASK-318: display name COALESCE(title, module name). */
  title: z.string().optional(),
  name: z.string(),
  status: z.enum(ASG_STATUSES),
  executorRoles: z.array(z.enum(ROLES)),
  assignee: PersonSchema.nullable(),
  openedAt: z.string().nullable(),
  submittedAt: z.string().nullable(),
  verifiedAt: z.string().nullable(),
  verifiedBy: PersonSchema.nullable(),
  /** BR-03, DEC-154: verified by the person who submitted it, in Setup mode. */
  selfVerified: z.boolean(),
  /** REQ-ENG-015: each step keeps its number of returns (attempt_no − 1). */
  returnCount: z.number().int(),
  /** SM-STEP "Open, shown as Returned": Open or In_Progress in an attempt after a Return. */
  returned: z.boolean(),
  /** DEC-170: assignment_modules.icon, the module's kit icon; null or unknown shows the grid. */
  icon: z.string().nullable(),
  /** DEC-93, DEC-145: what the user may do on the step now. */
  allowedActions: z.array(z.enum(STEP_ACTIONS)),
});
export type SpkDetailStep = z.infer<typeof SpkDetailStepSchema>;

const decisionNote = z.string().trim().max(500);

/** REQ-ENG-005, DEC-154, DEC-155 [11]: the Verify note is optional; blank counts as absent. */
export const StepVerifyRequestSchema = z.strictObject({
  note: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    decisionNote.min(1).optional(),
  ),
});
export type StepVerifyRequest = z.infer<typeof StepVerifyRequestSchema>;

/** REQ-ENG-005, AC-ENG-005: a Return needs a note. */
export const StepReturnRequestSchema = z.strictObject({
  note: z
    .string({ error: 'Write a note to return the step.' })
    .trim()
    .min(1, 'Write a note to return the step.')
    .max(500),
});
export type StepReturnRequest = z.infer<typeof StepReturnRequestSchema>;

/**
 * REQ-ENG-011, DEC-156: assign or reassign a step. The reason is needed only to reassign (checked by
 * the service); `expectedAssigneeId` is the assignee the dialog showed (NFR-03, §5.30).
 */
export const StepAssignRequestSchema = z.strictObject({
  userId: z.number().int().positive(),
  reason: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    decisionNote.min(1).optional(),
  ),
  expectedAssigneeId: z.number().int().positive().nullable(),
});
export type StepAssignRequest = z.infer<typeof StepAssignRequestSchema>;

/** REQ-ENG-011, DEC-59: a release needs a reason. */
export const StepReleaseRequestSchema = z.strictObject({
  reason: z
    .string({ error: 'Write a reason to release the step.' })
    .trim()
    .min(1, 'Write a reason to release the step.')
    .max(500),
});
export type StepReleaseRequest = z.infer<typeof StepReleaseRequestSchema>;

/** DEC-156, DEC-157 [3]: the users the AssignStep dialog offers. */
const StepUserSchema = z.object({ id: z.number().int(), name: z.string(), role: z.enum(ROLES) });
/** DEC-156, DEC-158: who may be named, and the holder as read with the list (null: unassigned). */
export const StepAssigneesSchema = z.object({
  users: z.array(StepUserSchema),
  assignee: StepUserSchema.nullable(),
});
export type StepAssignees = z.infer<typeof StepAssigneesSchema>;

/** §5.29 [8]: the answer to Verify and Return. */
export const StepDecisionResponseSchema = z.object({
  spk: z.object({
    id: z.number().int(),
    status: z.enum(SPK_STATUSES),
    version: z.number().int(),
  }),
  step: SpkDetailStepSchema,
});
export type StepDecisionResponse = z.infer<typeof StepDecisionResponseSchema>;

/** The SPK and its steps after the submit (REQ-ENG-002, T7, T11). */
export const StepSubmitResponseSchema = z.object({
  spk: z.object({
    id: z.number().int(),
    status: z.enum(SPK_STATUSES),
    version: z.number().int(),
  }),
  steps: z.array(
    z.object({
      id: z.number().int(),
      sequenceNo: z.number().int(),
      status: z.enum(ASG_STATUSES),
    }),
  ),
});
export type StepSubmitResponse = z.infer<typeof StepSubmitResponseSchema>;

/** REQ-SPK-011, ui.md 7.5 ApprovalBlock and the History tab: one row of spk_approvals. */
export const SpkDetailApprovalSchema = z.object({
  stage: z.enum(APPROVAL_STAGES),
  action: z.enum(APPROVAL_ACTIONS),
  by: PersonSchema,
  actedAt: z.string(),
  note: z.string().nullable(),
  selfApproved: z.boolean(),
});
export type SpkDetailApproval = z.infer<typeof SpkDetailApprovalSchema>;

/** REQ-SPK-011, DEC-127: what SPKDetail shows in phase 1. */
export const SpkDetailSchema = z.object({
  spk: SpkHeaderSchema,
  vehicle: z.object({
    id: z.number().int(),
    licensePlate: z.string(),
    className: z.string(),
    unitKind: z.enum(UNIT_KINDS),
    currentOdometer: z.number().int(),
  }),
  createdBy: PersonSchema,
  steps: z.array(SpkDetailStepSchema),
  approvals: z.array(SpkDetailApprovalSchema),
  /** §5.28, DEC-152: the step time log of every step, with corrections. */
  timeEvents: z.array(StepTimeEventViewSchema),
  /** Money as decimal strings (NUMERIC 14,2): labour, parts, document, stooring and their sum. */
  costs: z.object({
    labor: z.string(),
    parts: z.string(),
    document: z.string(),
    stooring: z.string(),
    total: z.string(),
  }),
  /** DEC-166, DEC-167: the completion card's actions and the reason a request is disabled. */
  completion: CompletionBlockSchema,
  /** TASK-318: the current graph, live split decisions and read-only workflow history. */
  workflow: SpkDetailWorkflowSchema,
});
export type SpkDetail = z.infer<typeof SpkDetailSchema>;

export const SpkDetailResponseSchema = z.object({ detail: SpkDetailSchema });
export type SpkDetailResponse = z.infer<typeof SpkDetailResponseSchema>;

/** §5.28: the shared step page (DEC-152), GET /spks/:id/steps/:stepId. */
export const StepWorkspaceSchema = z.object({
  spk: z.object({
    id: z.number().int(),
    spkNumber: z.string(),
    licensePlate: z.string(),
    title: z.string(),
    status: z.enum(SPK_STATUSES),
  }),
  step: z.object({
    id: z.number().int(),
    sequenceNo: z.number().int(),
    stepCount: z.number().int(),
    name: z.string(),
    status: z.enum(ASG_STATUSES),
    executorRoles: z.array(z.enum(ROLES)),
    assignee: PersonSchema.nullable(),
    tracksWorkTime: z.boolean(),
    /** DEC-170: assignment_modules.icon of the step's module; null or unknown shows the grid. */
    icon: z.string().nullable(),
    attemptNo: z.number().int(),
    /** The Open of attempt 1, or the Return of a later attempt. */
    attemptStart: z.string().nullable(),
    startedAt: z.string().nullable(),
    startEntered: z.boolean(),
    paused: z
      .object({ at: z.string(), reason: z.enum(PAUSE_REASONS), note: z.string().nullable() })
      .nullable(),
    /** StepLocked card "Verified by" (information only, DEC-154). */
    verifierRole: z.enum(ROLES),
    /** StepLocked: "Waits for step n−1 <name> to be submitted"; null for step 1. */
    previous: z.object({ sequenceNo: z.number().int(), name: z.string() }).nullable(),
    /** StepReturned: the Return event of the current attempt, while Open or In_Progress. */
    returned: z.object({ by: PersonSchema, at: z.string(), note: z.string() }).nullable(),
  }),
  /** The server's time, so the Start earlier choices never trust the browser clock. */
  serverNow: z.string(),
  allowedActions: z.array(z.enum(STEP_ACTIONS)),
});
export type StepWorkspace = z.infer<typeof StepWorkspaceSchema>;
export const StepWorkspaceResponseSchema = z.object({ workspace: StepWorkspaceSchema });
export type StepWorkspaceResponse = z.infer<typeof StepWorkspaceResponseSchema>;

/** §5.29, StepVerify: the evidence of one submitted step, GET /spks/:id/steps/:stepId/verification. */
export const StepVerificationSchema = z.object({
  spk: z.object({
    id: z.number().int(),
    spkNumber: z.string(),
    licensePlate: z.string(),
    title: z.string(),
    status: z.enum(SPK_STATUSES),
  }),
  step: z.object({
    id: z.number().int(),
    sequenceNo: z.number().int(),
    stepCount: z.number().int(),
    name: z.string(),
    status: z.enum(ASG_STATUSES),
    attemptNo: z.number().int(),
    tracksWorkTime: z.boolean(),
  }),
  /** The last Submit event; null before any submit. */
  submitted: z
    .object({ by: PersonSchema, at: z.string(), onBehalfOf: z.string().nullable() })
    .nullable(),
  /** DEC-155 [7]: the submitted attempt's effective times; null when not tracked (REQ-ENG-017). */
  times: z
    .object({
      attemptNo: z.number().int(),
      workedSeconds: z.number().int(),
      pausedSeconds: z.number().int(),
      pauseReasons: z.array(z.enum(PAUSE_REASONS)),
      totalWorkedSeconds: z.number().int(),
      totalPausedSeconds: z.number().int(),
    })
    .nullable(),
  /** The step's files by slot, in the §9.1 order of attachment_t. */
  slots: z.array(z.object({ slot: z.enum(ATTACHMENT_TYPES), files: z.array(StoredFileSchema) })),
  allowedActions: z.array(z.enum(STEP_ACTIONS)),
  /** C-18: why Verify is refused, so the button shows disabled with its reason. */
  verifyRefusal: z.string().nullable(),
});
export type StepVerification = z.infer<typeof StepVerificationSchema>;
export const StepVerificationResponseSchema = z.object({ verification: StepVerificationSchema });
export type StepVerificationResponse = z.infer<typeof StepVerificationResponseSchema>;
