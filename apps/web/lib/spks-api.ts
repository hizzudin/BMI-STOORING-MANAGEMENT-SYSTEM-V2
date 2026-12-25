import type { ApiClient } from '@bmi/api-client';
import type {
  CompletionRequest,
  SpkCancelRequest,
  SpkListQuery,
  SpkRequest,
  SplitDecisionRequest,
  SpkSubmitRequest,
  SpkUpdateRequest,
} from '@bmi/shared';
import { browserApi, settle } from './auth-api';

/** Create SPK (REQ-SPK-001, REQ-SPK-013, REQ-SPK-015, DEC-126) through the generated client. */
export function spksApi(given?: ApiClient) {
  let made: ApiClient | undefined = given;
  const client = () => (made ??= browserApi());
  const path = (id: number) => ({ params: { path: { id: String(id) } } });
  return {
    options: () => settle(client().GET('/spks/options')),
    get: (id: number) => settle(client().GET('/spks/{id}', path(id))),
    /** TASK-207, NFR-01: create, save and submit send a key; a retry sends the same key. */
    create: (body: SpkRequest, key: string) =>
      settle(client().POST('/spks', { body, headers: { 'Idempotency-Key': key } })),
    update: (id: number, body: SpkUpdateRequest, key: string) =>
      settle(
        client().PATCH('/spks/{id}', { ...path(id), body, headers: { 'Idempotency-Key': key } }),
      ),
    /** T2, DEC-160: the fields, the steps and the version, checked and submitted at once. */
    submit: (id: number, body: SpkSubmitRequest, key: string) =>
      settle(
        client().POST('/spks/{id}/submit', {
          ...path(id),
          body,
          headers: { 'Idempotency-Key': key },
        }),
      ),
    list: (query?: SpkListQuery) => settle(client().GET('/spks', { params: { query } })),
    getDetail: (id: number) => settle(client().GET('/spks/{id}/detail', path(id))),
    /** TASK-319, REQ-SPK-022: the held-split decision command; NFR-01 key per attempt. */
    decideSplit: (id: number, decisionId: number, body: SplitDecisionRequest, key: string) =>
      settle(
        client().POST('/spks/{id}/junction-decisions/{decisionId}/decide', {
          params: { path: { id: String(id), decisionId: String(decisionId) } },
          body,
          headers: { 'Idempotency-Key': key },
        }),
      ),
    /** T6, DEC-129; NFR-01: a retry of the same cancel sends the same key. */
    cancel: (id: number, body: SpkCancelRequest, key: string) =>
      settle(
        client().POST('/spks/{id}/cancel', {
          ...path(id),
          body,
          headers: { 'Idempotency-Key': key },
        }),
      ),
    /** T15, DEC-140: an Approver cancels an open SPK; NFR-01 as for `cancel`. */
    approverCancel: (id: number, body: SpkCancelRequest, key: string) =>
      settle(
        client().POST('/spks/{id}/approver-cancel', {
          ...path(id),
          body,
          headers: { 'Idempotency-Key': key },
        }),
      ),
    /** T13, DEC-166: the completion request at the version on screen; NFR-01 as for `cancel`. */
    requestCompletion: (id: number, body: CompletionRequest, key: string) =>
      settle(
        client().POST('/spks/{id}/request-completion', {
          ...path(id),
          body,
          headers: { 'Idempotency-Key': key },
        }),
      ),
  };
}

export type SpksApi = ReturnType<typeof spksApi>;
