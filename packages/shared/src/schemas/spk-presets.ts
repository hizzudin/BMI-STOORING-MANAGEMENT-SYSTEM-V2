import { z } from 'zod';
import { SPK_CATEGORIES } from '../enums/index.js';
import { ComposerStepSchema } from '../registry/composer.js';

/**
 * TASK-208 (specs/design.md 5.32, REQ-REG-003, REQ-ENG-004, DEC-162, DEC-163): SPK presets. A
 * preset is one name with versions; every schema names a preset by the id of its newest version.
 */

/** What may be done on the SPK presets page: Save as preset, and open Create SPK from it. */
export const SPK_PRESETS_PAGE_ACTIONS = ['create', 'compose'] as const;
export type SpkPresetsPageAction = (typeof SPK_PRESETS_PAGE_ACTIONS)[number];

/** What may be done on one preset (every version at once, DEC-162 (3)). */
export const SPK_PRESET_ACTIONS = ['rename', 'deactivate'] as const;
export type SpkPresetAction = (typeof SPK_PRESET_ACTIONS)[number];

export const SPK_PRESET_STATUSES = ['Active', 'Inactive'] as const;

export const PresetNameSchema = z
  .string()
  .trim()
  .min(1, { error: 'Enter a preset name.' })
  .max(100, { error: 'A preset name has at most 100 characters.' });

/** A preset step with its place in the list. */
export const SpkPresetStepSchema = ComposerStepSchema.extend({
  sequenceNo: z.number().int().min(1),
});
export type SpkPresetStep = z.infer<typeof SpkPresetStepSchema>;

/** DEC-162 (6): Save as preset needs a step and a category and runs no other submit check. */
export const SpkPresetRequestSchema = z.object({
  name: PresetNameSchema,
  category: z.enum(SPK_CATEGORIES, { error: 'Choose a category before saving a preset.' }),
  requiresDowntime: z.boolean(),
  steps: z
    .array(ComposerStepSchema)
    .min(1, { error: 'Add at least one step before saving a preset.' })
    .max(50, { error: 'A preset has at most 50 steps.' }),
});
export type SpkPresetRequest = z.infer<typeof SpkPresetRequestSchema>;

/** DEC-163: `currentName` is the name the panel shows; a changed name is refused (NFR-03). */
export const SpkPresetRenameRequestSchema = z.object({
  name: PresetNameSchema,
  currentName: z.string().min(1).max(100),
});
export type SpkPresetRenameRequest = z.infer<typeof SpkPresetRenameRequestSchema>;

/** A preset at its newest version, with what uses it. */
export const SpkPresetSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  category: z.enum(SPK_CATEGORIES),
  requiresDowntime: z.boolean(),
  version: z.number().int(),
  status: z.enum(SPK_PRESET_STATUSES),
  steps: z.array(SpkPresetStepSchema),
  /** TASK-209 adds the PM package kind; TASK-607 adds Alert rule. */
  usedBy: z.array(
    z.object({
      kind: z.enum(['Document type', 'PM package']),
      id: z.number().int(),
      name: z.string(),
    }),
  ),
  allowedActions: z.array(z.enum(SPK_PRESET_ACTIONS)),
});
export type SpkPreset = z.infer<typeof SpkPresetSchema>;

export const SpkPresetListResponseSchema = z.object({
  presets: z.array(SpkPresetSchema),
  allowedActions: z.array(z.enum(SPK_PRESETS_PAGE_ACTIONS)),
});
export type SpkPresetListResponse = z.infer<typeof SpkPresetListResponseSchema>;

export const SpkPresetResponseSchema = z.object({ preset: SpkPresetSchema });
export type SpkPresetResponse = z.infer<typeof SpkPresetResponseSchema>;
