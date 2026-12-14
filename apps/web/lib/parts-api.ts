import type { ApiClient } from '@bmi/api-client';
import type {
  PartDetailResponse,
  PartRequest,
  PartStatusRequest,
  PartUpdateRequest,
  StockCardQuery,
} from '@bmi/shared';
import { browserApi, settle, type Outcome } from './auth-api';

const NOT_FOUND: Outcome<PartDetailResponse> = {
  ok: false,
  status: 404,
  message: 'This part does not exist.',
};

/**
 * The parts master (TASK-302, REQ-INV-001 to REQ-INV-003, DEC-178) through the generated client.
 * NFR-01: each change takes its Idempotency-Key from the screen, so a retry sends the same key.
 */
export function partsApi(given?: ApiClient) {
  let made: ApiClient | undefined = given;
  const client = () => (made ??= browserApi());
  const path = (id: number) => ({ params: { path: { id: String(id) } } });
  const headers = (key: string) => ({ headers: { 'Idempotency-Key': key } });
  return {
    list: () => settle(client().GET('/parts')),
    /** An address such as /inventory/abc has no number to ask for. */
    get: async (id: number): Promise<Outcome<PartDetailResponse>> =>
      Number.isInteger(id) ? settle(client().GET('/parts/{id}', path(id))) : NOT_FOUND,
    /** One page of the stock card, newest first (REQ-INV-007). */
    stockCards: (id: number, query: Partial<StockCardQuery>) =>
      settle(client().GET('/parts/{id}/stock-cards', { params: { ...path(id).params, query } })),
    create: (body: PartRequest, key: string) =>
      settle(client().POST('/parts', { body, ...headers(key) })),
    update: (id: number, body: PartUpdateRequest, key: string) =>
      settle(client().PATCH('/parts/{id}', { ...path(id), body, ...headers(key) })),
    deactivate: (id: number, body: PartStatusRequest, key: string) =>
      settle(client().POST('/parts/{id}/deactivate', { ...path(id), body, ...headers(key) })),
    activate: (id: number, body: PartStatusRequest, key: string) =>
      settle(client().POST('/parts/{id}/activate', { ...path(id), body, ...headers(key) })),
  };
}

export type PartsApi = ReturnType<typeof partsApi>;
