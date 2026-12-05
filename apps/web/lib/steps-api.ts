import type { ApiClient } from '@bmi/api-client';
import type {
  StepAssignRequest,
  StepPauseRequest,
  StepReleaseRequest,
  StepResumeRequest,
  StepReturnRequest,
  StepStartEarlierRequest,
  StepStartRequest,
  StepSubmitRequest,
  StepTimeCorrectionRequest,
  StepVerifyRequest,
} from '@bmi/shared';
import { browserApi, settle } from './auth-api';

/**
 * TASK-204 (DEC-152): the step page and the time correction through the generated client; TASK-205
 * adds the verification read, Verify and Return; TASK-206 the assignee list, Assign and Release. Every
 * action sends an Idempotency-Key; a retry of the same action sends the same key (NFR-01).
 */
export function stepsApi(given?: ApiClient) {
  let made: ApiClient | undefined = given;
  const client = () => (made ??= browserApi());
  const path = (spkId: number, stepId: number) => ({
    params: { path: { id: String(spkId), stepId: String(stepId) } },
  });
  const key = (value: string) => ({ headers: { 'Idempotency-Key': value } });
  return {
    getWorkspace: (spkId: number, stepId: number) =>
      settle(client().GET('/spks/{id}/steps/{stepId}', path(spkId, stepId))),
    start: (spkId: number, stepId: number, body: StepStartRequest, idempotencyKey: string) =>
      settle(
        client().POST('/spks/{id}/steps/{stepId}/start', {
          ...path(spkId, stepId),
          body,
          ...key(idempotencyKey),
        }),
      ),
    startEarlier: (
      spkId: number,
      stepId: number,
      body: StepStartEarlierRequest,
      idempotencyKey: string,
    ) =>
      settle(
        client().POST('/spks/{id}/steps/{stepId}/start-earlier', {
          ...path(spkId, stepId),
          body,
          ...key(idempotencyKey),
        }),
      ),
    pause: (spkId: number, stepId: number, body: StepPauseRequest, idempotencyKey: string) =>
      settle(
        client().POST('/spks/{id}/steps/{stepId}/pause', {
          ...path(spkId, stepId),
          body,
          ...key(idempotencyKey),
        }),
      ),
    resume: (spkId: number, stepId: number, body: StepResumeRequest, idempotencyKey: string) =>
      settle(
        client().POST('/spks/{id}/steps/{stepId}/resume', {
          ...path(spkId, stepId),
          body,
          ...key(idempotencyKey),
        }),
      ),
    submit: (spkId: number, stepId: number, body: StepSubmitRequest, idempotencyKey: string) =>
      settle(
        client().POST('/spks/{id}/steps/{stepId}/submit', {
          ...path(spkId, stepId),
          body,
          ...key(idempotencyKey),
        }),
      ),
    /** TASK-205 (REQ-ENG-010): StepVerify, the submitted step with its times and files. */
    getVerification: (spkId: number, stepId: number) =>
      settle(client().GET('/spks/{id}/steps/{stepId}/verification', path(spkId, stepId))),
    /** REQ-ENG-005, REQ-ENG-007: Verify, never the actor's own submit outside Setup mode. */
    verify: (spkId: number, stepId: number, body: StepVerifyRequest, idempotencyKey: string) =>
      settle(
        client().POST('/spks/{id}/steps/{stepId}/verify', {
          ...path(spkId, stepId),
          body,
          ...key(idempotencyKey),
        }),
      ),
    /** REQ-ENG-005, REQ-ENG-015: Return with a note; the step opens in a new attempt. */
    returnStep: (spkId: number, stepId: number, body: StepReturnRequest, idempotencyKey: string) =>
      settle(
        client().POST('/spks/{id}/steps/{stepId}/return', {
          ...path(spkId, stepId),
          body,
          ...key(idempotencyKey),
        }),
      ),
    /** REQ-ENG-011, DEC-156, DEC-158: who may be named for the step, and its current assignee. */
    assignees: (spkId: number, stepId: number) =>
      settle(client().GET('/spks/{id}/steps/{stepId}/assignees', path(spkId, stepId))),
    /** REQ-ENG-011, AC-ENG-006: assign or reassign the step; a reassign carries a reason. */
    assign: (spkId: number, stepId: number, body: StepAssignRequest, idempotencyKey: string) =>
      settle(
        client().POST('/spks/{id}/steps/{stepId}/assign', {
          ...path(spkId, stepId),
          body,
          ...key(idempotencyKey),
        }),
      ),
    /** DEC-156: the holder or the System Admin releases the paused or not started step. */
    release: (spkId: number, stepId: number, body: StepReleaseRequest, idempotencyKey: string) =>
      settle(
        client().POST('/spks/{id}/steps/{stepId}/release', {
          ...path(spkId, stepId),
          body,
          ...key(idempotencyKey),
        }),
      ),
    /** REQ-ENG-014, DEC-152: the System Admin corrects one recorded event of a step. */
    correctTime: (
      spkId: number,
      stepId: number,
      body: StepTimeCorrectionRequest,
      idempotencyKey: string,
    ) =>
      settle(
        client().POST('/spks/{id}/steps/{stepId}/time-corrections', {
          ...path(spkId, stepId),
          body,
          ...key(idempotencyKey),
        }),
      ),
  };
}

export type StepsApi = ReturnType<typeof stepsApi>;

/** NFR-01: one key per attempt of an action; a retry reuses it. */
export const newIdempotencyKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
