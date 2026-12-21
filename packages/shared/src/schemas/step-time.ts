import { z } from 'zod';
import { PersonSchema } from './person.js';

/** §9.6 step_time_events.event (DEC-87). */
export const TIME_EVENTS = [
  'Open',
  'Start',
  'Pause',
  'Resume',
  'Submit',
  'Return',
  'Verify',
  'Skip',
] as const;
export type TimeEventKind = (typeof TIME_EVENTS)[number];

/** §9.6 step_time_events.pause_reason; Change_Request is written by the system only (REQ-ENG-013). */
export const PAUSE_REASONS = [
  'Waiting_Parts',
  'Waiting_Vehicle',
  'Waiting_Vendor_Agency',
  'Break_Shift_End',
  'Change_Request',
  'Other',
] as const;
export type PauseReason = (typeof PAUSE_REASONS)[number];

/** C-21: the reasons a user may pick. */
export const USER_PAUSE_REASONS = [
  'Waiting_Parts',
  'Waiting_Vehicle',
  'Waiting_Vendor_Agency',
  'Break_Shift_End',
  'Other',
] as const satisfies readonly PauseReason[];
export type UserPauseReason = (typeof USER_PAUSE_REASONS)[number];

export const PAUSE_REASON_LABELS: Record<PauseReason, string> = {
  Waiting_Parts: 'Waiting for parts',
  Waiting_Vehicle: 'Waiting for the vehicle',
  Waiting_Vendor_Agency: 'Waiting for vendor or agency',
  Break_Shift_End: 'Break or shift ended',
  Change_Request: 'Change request',
  Other: 'Other',
};

/** C-20: why the executor starts from an earlier time (REQ-ENG-014). */
export const START_EARLIER_REASONS = ['Forgot_Start', 'No_Signal', 'Phone_Off'] as const;
export type StartEarlierReason = (typeof START_EARLIER_REASONS)[number];
export const START_EARLIER_LABELS: Record<StartEarlierReason, string> = {
  Forgot_Start: 'Forgot to press Start',
  No_Signal: 'No signal',
  Phone_Off: 'Phone was off',
};
/** C-20: the panel's choices, in minutes before now. */
export const START_EARLIER_MINUTES = [15, 30, 60, 120] as const;

/** DEC-153: every time in a request is ISO 8601 with an offset. */
const isoTime = z.iso.datetime({ offset: true });
const workshop = z.string().trim().min(1).max(150);

/** REQ-ENG-016, DEC-153: the phone time of an offline action comes only with the phone clock. */
const offline = {
  at: isoTime.optional(),
  deviceNow: isoTime.optional(),
  onBehalfOf: workshop.optional(),
};
const pairedOffline = (body: { at?: string | undefined; deviceNow?: string | undefined }) =>
  (body.at === undefined) === (body.deviceNow === undefined);
const PAIR_MESSAGE = { message: 'Send the phone time together with the phone clock.' };

export const StepStartRequestSchema = z.strictObject(offline).refine(pairedOffline, PAIR_MESSAGE);
export type StepStartRequest = z.infer<typeof StepStartRequestSchema>;

export const StepResumeRequestSchema = z.strictObject(offline).refine(pairedOffline, PAIR_MESSAGE);
export type StepResumeRequest = z.infer<typeof StepResumeRequestSchema>;

export const StepStartEarlierRequestSchema = z.strictObject({
  startedAt: isoTime,
  reason: z.enum(START_EARLIER_REASONS),
  onBehalfOf: workshop.optional(),
});
export type StepStartEarlierRequest = z.infer<typeof StepStartEarlierRequestSchema>;

export const StepPauseRequestSchema = z
  .strictObject({
    reason: z.enum(USER_PAUSE_REASONS),
    note: z.string().max(500).optional(),
    ...offline,
  })
  .refine(pairedOffline, PAIR_MESSAGE)
  .refine((body) => body.reason !== 'Other' || (body.note ?? '').trim().length > 0, {
    message: 'Write a note for Other.',
    path: ['note'],
  });
export type StepPauseRequest = z.infer<typeof StepPauseRequestSchema>;

/** DEC-145: `POST /spks/:id/steps/:stepId/submit`, with the ids of the step's files (8.1). */
export const StepSubmitRequestSchema = z
  .strictObject({ fileIds: z.array(z.number().int().positive()).max(50), ...offline })
  .refine(pairedOffline, PAIR_MESSAGE);
export type StepSubmitRequest = z.infer<typeof StepSubmitRequestSchema>;

/** REQ-ENG-014, DEC-152: the System Admin corrects one recorded event. */
export const StepTimeCorrectionRequestSchema = z.strictObject({
  eventId: z.number().int().positive(),
  newAt: isoTime,
  reason: z.string().trim().min(1).max(500),
});
export type StepTimeCorrectionRequest = z.infer<typeof StepTimeCorrectionRequestSchema>;

export const StepTimeCorrectionViewSchema = z.object({
  oldAt: z.string(),
  newAt: z.string(),
  reason: z.string(),
  by: PersonSchema,
  correctedAt: z.string(),
});
export type StepTimeCorrectionView = z.infer<typeof StepTimeCorrectionViewSchema>;

/** §5.28: one event of the step time log as SPKDetail shows it, with its effective time. */
export const StepTimeEventViewSchema = z.object({
  id: z.number().int(),
  stepId: z.number().int(),
  sequenceNo: z.number().int(),
  stepName: z.string(),
  /** TASK-318: derived start label and display Title when the SPK detail read supplies them. */
  label: z.string().optional(),
  title: z.string().optional(),
  attemptNo: z.number().int(),
  event: z.enum(TIME_EVENTS),
  at: z.string(),
  recordedAt: z.string(),
  /** The recorded time, when a correction changed it. */
  originalAt: z.string().nullable(),
  pauseReason: z.enum(PAUSE_REASONS).nullable(),
  note: z.string().nullable(),
  enteredLate: z.boolean(),
  clockFlag: z.boolean(),
  recordedLate: z.boolean(),
  /** Null for a System event. */
  actor: PersonSchema.nullable(),
  onBehalfOf: z.string().nullable(),
  corrections: z.array(StepTimeCorrectionViewSchema),
  correctable: z.boolean(),
});
export type StepTimeEventView = z.infer<typeof StepTimeEventViewSchema>;

export const StepTimeEventsResponseSchema = z.object({
  timeEvents: z.array(StepTimeEventViewSchema),
});
export type StepTimeEventsResponse = z.infer<typeof StepTimeEventsResponseSchema>;
