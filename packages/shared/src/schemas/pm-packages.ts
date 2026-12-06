import { z } from 'zod';
import { UNIT_KINDS, type UnitKind } from './vehicle-classes.js';

/**
 * TASK-209 (specs/design.md 5.33, REQ-REG-007, DEC-70, DEC-164, DEC-165): PM packages per vehicle
 * class. A package belongs to one class; a Towed class takes days only; the SPK preset is optional.
 */

/** What may be done on the PM packages page (New package). */
export const PM_PACKAGE_PAGE_ACTIONS = ['create'] as const;
export type PmPackagePageAction = (typeof PM_PACKAGE_PAGE_ACTIONS)[number];

/** What may be done to one package. */
export const PM_PACKAGE_ACTIONS = ['edit', 'deactivate', 'activate'] as const;
export type PmPackageAction = (typeof PM_PACKAGE_ACTIONS)[number];

export const PM_PACKAGE_STATUSES = ['Active', 'Inactive'] as const;

/**
 * DEC-164 (4), DEC-165: trimmed, 1 to 20 characters of letters, digits, spaces, hyphens or
 * underscores and at least one letter or digit; unique per class regardless of case.
 */
export const PmPackageCodeSchema = z
  .string()
  .trim()
  .min(1, { error: 'Enter a package code.' })
  .max(20, { error: 'A package code has at most 20 characters.' })
  .regex(/^(?=.*[A-Za-z0-9])[A-Za-z0-9 _-]+$/, {
    error: 'Use letters, digits, spaces, hyphens or underscores in the package code.',
  });

export const PmPackageNameSchema = z
  .string()
  .trim()
  .min(1, { error: 'Enter a package name.' })
  .max(100, { error: 'A package name has at most 100 characters.' });

export const PmTaskSchema = z
  .string()
  .trim()
  .min(1, { error: 'Enter the task or remove the line.' })
  .max(200, { error: 'A task has at most 200 characters.' });

const intervalKm = z
  .number({ error: 'Enter the interval in km as a whole number.' })
  .int({ error: 'Enter the interval in km as a whole number.' })
  .min(1, { error: 'The interval in km must be above 0.' })
  .nullable();

const intervalDays = z
  .number({ error: 'Enter the interval in days as a whole number.' })
  .int({ error: 'Enter the interval in days as a whole number.' })
  .min(1, { error: 'The interval in days must be above 0.' });

/**
 * DEC-164 (2): the class decides the intervals. A Towed class uses days only; every other class
 * needs both. The server runs it on the stored class, so a hidden field cannot bypass it.
 */
export function pmIntervalProblem(
  unitKind: UnitKind,
  km: number | null,
  days: number | null,
): string | null {
  if (unitKind === 'Towed' && km !== null) return 'A Towed class uses days only.';
  if (unitKind === 'Powered' && km === null) return 'Enter the interval in km.';
  if (km !== null && km <= 0) return 'The interval in km must be above 0.';
  if (days === null) return 'Enter the interval in days.';
  if (days <= 0) return 'The interval in days must be above 0.';
  return null;
}

const code = PmPackageCodeSchema;
const name = PmPackageNameSchema;
const tasks = z
  .array(PmTaskSchema)
  .min(1, { error: 'Add at least one task.' })
  .max(50, { error: 'A package has at most 50 tasks.' });
const presetId = z.number().int().positive().nullable();

/** C-31: New package, with its class and its code. */
export const PmPackageRequestSchema = z.object({
  code,
  name,
  vehicleClassId: z
    .number({ error: 'Choose the vehicle class from the list.' })
    .int({ error: 'Choose the vehicle class from the list.' })
    .positive({ error: 'Choose the vehicle class from the list.' }),
  intervalKm,
  intervalDays,
  presetId: presetId.default(null),
  tasks,
});
export type PmPackageRequest = z.infer<typeof PmPackageRequestSchema>;

/** C-17: the class is fixed; an absent presetId keeps the stored value, null clears it (DEC-165 S2). */
export const PmPackageUpdateRequestSchema = z.object({
  code,
  name,
  intervalKm,
  intervalDays,
  presetId: presetId.optional(),
  tasks,
  version: z
    .number({ error: 'Reload the package before saving it again.' })
    .int({ error: 'Reload the package before saving it again.' })
    .positive({ error: 'Reload the package before saving it again.' }),
});
export type PmPackageUpdateRequest = z.infer<typeof PmPackageUpdateRequestSchema>;

/** Deactivate and Activate: the visible version, so a stale page is refused (NFR-03). */
export const PmPackageStatusRequestSchema = z.object({
  version: z
    .number({ error: 'Reload the package before saving it again.' })
    .int({ error: 'Reload the package before saving it again.' })
    .positive({ error: 'Reload the package before saving it again.' }),
});
export type PmPackageStatusRequest = z.infer<typeof PmPackageStatusRequestSchema>;

/** The preset a package drafts from, at its newest version; null = None. */
export const PmPackagePresetSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  version: z.number().int(),
  active: z.boolean(),
});
export type PmPackagePreset = z.infer<typeof PmPackagePresetSchema>;

export const PmPackageTaskSchema = z.object({
  id: z.number().int(),
  description: z.string(),
});
export type PmPackageTask = z.infer<typeof PmPackageTaskSchema>;

export const PmPackageSchema = z.object({
  id: z.number().int(),
  code: z.string(),
  name: z.string(),
  vehicleClassId: z.number().int(),
  vehicleClassName: z.string(),
  unitKind: z.enum(UNIT_KINDS),
  intervalKm: z.number().int().nullable(),
  intervalDays: z.number().int(),
  presetId: z.number().int().nullable(),
  preset: PmPackagePresetSchema.nullable(),
  isActive: z.boolean(),
  status: z.enum(PM_PACKAGE_STATUSES),
  tasks: z.array(PmPackageTaskSchema),
  version: z.number().int(),
  allowedActions: z.array(z.enum(PM_PACKAGE_ACTIONS)),
});
export type PmPackage = z.infer<typeof PmPackageSchema>;

export const PmPackageListResponseSchema = z.object({
  packages: z.array(PmPackageSchema),
  /** §9.3: the classes the filter and the form offer; an inactive class takes no new package. */
  classes: z.array(
    z.object({
      id: z.number().int(),
      code: z.string(),
      name: z.string(),
      unitKind: z.enum(UNIT_KINDS),
      isActive: z.boolean(),
    }),
  ),
  /** The active presets at their newest version, and any inactive one a package names. */
  presets: z.array(PmPackagePresetSchema),
  allowedActions: z.array(z.enum(PM_PACKAGE_PAGE_ACTIONS)),
});
export type PmPackageListResponse = z.infer<typeof PmPackageListResponseSchema>;

export const PmPackageResponseSchema = z.object({ pmPackage: PmPackageSchema });
export type PmPackageResponse = z.infer<typeof PmPackageResponseSchema>;
