import { z } from 'zod';
import { ROLES } from '../enums/index.js';

/** A person as SPKDetail names them: "Planner Sari". */
export const PersonSchema = z.object({ name: z.string(), role: z.enum(ROLES).nullable() });
export type Person = z.infer<typeof PersonSchema>;
