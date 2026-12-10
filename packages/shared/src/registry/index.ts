import { z } from 'zod';
import { ROLES } from '../enums/index.js';

/**
 * TASK-203 (specs/design.md 5.26, DEC-148, DEC-149): the shapes of an `assignment_modules` row
 * (§9.6), so the designer, the SPK document and the scope lock read data, never a module name.
 */

/** A free field of the step options or of a creation section. */
export const FieldSchema = z
  .object({
    key: z.string().min(1).max(40),
    label: z.string().min(1).max(100),
    type: z.enum(['text', 'number', 'boolean', 'select']),
    required: z.boolean(),
    options: z.array(z.string().min(1)).optional(),
  })
  .strict()
  .refine((field) => field.type !== 'select' || (field.options?.length ?? 0) > 0, {
    error: 'A select field needs at least one option.',
  });
export type Field = z.infer<typeof FieldSchema>;

/** DEC-160 (review nit 6): the composer keys values by field key, so a key is used once. */
const distinctKeys = (fields: readonly Field[]) =>
  new Set(fields.map((field) => field.key)).size === fields.length;

/** `config_schema`: the settings the designer may give each step. */
export const ConfigSchemaSchema = z
  .object({ fields: z.array(FieldSchema) })
  .strict()
  .refine((schema) => distinctKeys(schema.fields), { error: 'Each field key is used once.' });

/** The lists a creation section may hold, from the 4.3 module contract table. */
export const CREATION_LISTS = [
  'parts_with_quantity',
  'parts',
  'tyre_sizes_with_quantity',
  'parts_to_check',
  'vehicle_document',
] as const;

/** `creation_schema`: what the SPK creator fills for a step; null shows only the step name. */
export const CreationSchemaSchema = z
  .object({
    required: z.boolean(),
    lists: z.array(z.enum(CREATION_LISTS)),
    fields: z.array(FieldSchema),
  })
  .strict()
  .refine((schema) => distinctKeys(schema.fields), { error: 'Each field key is used once.' });

/** `scope_rules` (BR-02): empty until TASK-306 decides its shape and enforcement (DEC-149). */
export const ScopeRulesSchema = z.object({}).strict();

/** DEC-172: one row of a module's completion section, printed in its step block of the SPK document. */
export const CompletionRowSchema = z
  .object({
    label: z.string().trim().min(1, 'Enter a row label.').max(100),
    value: z.string().trim().min(1, 'Enter a row value.').max(500),
  })
  .strict();
export type CompletionRow = z.infer<typeof CompletionRowSchema>;

/** DEC-172: `completion_section` v1; the module's `documentRows` returns the rows it prints. */
export const CompletionSectionSchema = z
  .object({ rows: z.array(CompletionRowSchema).max(20, 'At most 20 rows.') })
  .strict();

export const COST_KINDS = ['Parts', 'Labor', 'Document', 'None'] as const;

/** One row of the registry, as a module's migration writes it. */
export const ModuleRowSchema = z.object({
  code: z.string().regex(/^[A-Z][A-Za-z_]{1,39}$/),
  name: z.string().min(1).max(100),
  uiComponent: z.string().min(1).max(80),
  configSchema: ConfigSchemaSchema.nullable(),
  creationSchema: CreationSchemaSchema.nullable(),
  executorRoles: z.array(z.enum(ROLES)).min(1),
  scopeRules: ScopeRulesSchema,
  completionSection: CompletionSectionSchema,
  costKind: z.enum(COST_KINDS),
  tracksWorkTime: z.boolean(),
  isActive: z.boolean(),
  sortOrder: z.number().int(),
  /** DEC-159: a web kit icon name for the palette and the step cards; null shows a generic icon. */
  icon: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,39}$/)
    .nullable(),
});
export type ModuleRow = z.infer<typeof ModuleRowSchema>;

/** DEC-150: how the Settings Modules screen shows a row; Not in code wins over is_active. */
export const MODULE_STATUSES = ['Active', 'Inactive', 'Not_in_code'] as const;
export type ModuleStatus = (typeof MODULE_STATUSES)[number];

/** DEC-151: what may be done to one module (from its policy table, DEC-93). */
export const MODULE_ACTIONS = ['rename', 'deactivate', 'activate'] as const;
export type ModuleAction = (typeof MODULE_ACTIONS)[number];

/** DEC-151: what may be done on the page: save the palette order, open an SPK it lists (spk.view). */
export const MODULE_PAGE_ACTIONS = ['reorder', 'openSpk'] as const;
export type ModulePageAction = (typeof MODULE_PAGE_ACTIONS)[number];

/** DEC-150: a module name, trimmed, 1 to 100 characters (unique regardless of case on the server). */
export const ModuleNameSchema = z.string().trim().min(1, 'Give a name.').max(100);

/** GET /assignment-modules: a row with whether its code exists, whether it is offered, and its use. */
export const AssignmentModuleSchema = ModuleRowSchema.omit({
  scopeRules: true,
  completionSection: true,
}).extend({
  /** DEC-148: a module in code exists for this row. */
  implemented: z.boolean(),
  /** REQ-REG-002: active and implemented, so Create SPK may offer it. */
  offered: z.boolean(),
  /** NFR-03, DEC-150: the optimistic lock a rename or an order save sends back. */
  version: z.number().int().min(1),
  status: z.enum(MODULE_STATUSES),
  /** DEC-150, DEC-151: SPKs not Completed or Cancelled with a step of this module. */
  openSpkCount: z.number().int().min(0),
  /** The newest 50 of them. */
  openSpks: z.array(z.object({ id: z.number().int(), spkNumber: z.string() })),
  allowedActions: z.array(z.enum(MODULE_ACTIONS)),
});
export type AssignmentModule = z.infer<typeof AssignmentModuleSchema>;

export const AssignmentModuleListResponseSchema = z.object({
  items: z.array(AssignmentModuleSchema),
  allowedActions: z.array(z.enum(MODULE_PAGE_ACTIONS)),
});
export type AssignmentModuleListResponse = z.infer<typeof AssignmentModuleListResponseSchema>;

/** PATCH /assignment-modules/:code (DEC-150): the new name and the version it was read at. */
export const ModuleRenameRequestSchema = z.object({
  name: ModuleNameSchema,
  version: z.number().int().min(1),
});
export type ModuleRenameRequest = z.infer<typeof ModuleRenameRequestSchema>;

/** PUT /assignment-modules/order (DEC-150): every module once, in the new palette order. */
export const ModuleOrderRequestSchema = z.object({
  items: z
    .array(z.object({ code: z.string().min(1).max(40), version: z.number().int().min(1) }))
    .min(1),
});
export type ModuleOrderRequest = z.infer<typeof ModuleOrderRequestSchema>;

/** REQ-REG-005, DEC-148: deactivate or activate with a reason. */
export const ModuleStatusChangeRequestSchema = z.object({
  reason: z.string().trim().min(1, 'Give a reason.').max(500),
});
export type ModuleStatusChangeRequest = z.infer<typeof ModuleStatusChangeRequestSchema>;
