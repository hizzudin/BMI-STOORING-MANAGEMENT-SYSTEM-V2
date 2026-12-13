import type { ApiClient } from '@bmi/api-client';
import type {
  GoodsReceiptDraftRequest,
  GoodsReceiptPostRequest,
  GoodsReceiptResponse,
  GoodsReceiptUpdateRequest,
  GoodsReceiptVersionRequest,
  GrCorrectionRequest,
} from '@bmi/shared';
import { browserApi, settle, type Outcome } from './auth-api';

const NOT_FOUND: Outcome<GoodsReceiptResponse> = {
  ok: false,
  status: 404,
  message: 'This Goods Receipt does not exist.',
};

/**
 * Goods Receipt and GR correction (TASK-303, REQ-INV-004, REQ-INV-005, DEC-179) through the generated
 * client. NFR-01: each change takes its Idempotency-Key from the screen, so a retry sends the same key.
 */
export function receiptsApi(given?: ApiClient) {
  let made: ApiClient | undefined = given;
  const client = () => (made ??= browserApi());
  const path = (id: number) => ({ params: { path: { id: String(id) } } });
  const headers = (key: string) => ({ headers: { 'Idempotency-Key': key } });
  return {
    list: (query: { q?: string; page: number; pageSize: number }) =>
      settle(client().GET('/goods-receipts', { params: { query } })),
    /** An address such as /inventory/receipts/abc has no number to ask for. */
    get: async (id: number): Promise<Outcome<GoodsReceiptResponse>> =>
      Number.isInteger(id) ? settle(client().GET('/goods-receipts/{id}', path(id))) : NOT_FOUND,
    create: (body: GoodsReceiptDraftRequest, key: string) =>
      settle(client().POST('/goods-receipts', { body, ...headers(key) })),
    update: (id: number, body: GoodsReceiptUpdateRequest, key: string) =>
      settle(client().PATCH('/goods-receipts/{id}', { ...path(id), body, ...headers(key) })),
    post: (id: number, body: GoodsReceiptPostRequest, key: string) =>
      settle(client().POST('/goods-receipts/{id}/post', { ...path(id), body, ...headers(key) })),
    remove: (id: number, body: GoodsReceiptVersionRequest, key: string) =>
      settle(client().POST('/goods-receipts/{id}/delete', { ...path(id), body, ...headers(key) })),
    correct: (id: number, body: GrCorrectionRequest, key: string) =>
      settle(
        client().POST('/goods-receipts/{id}/corrections', { ...path(id), body, ...headers(key) }),
      ),
  };
}

export type ReceiptsApi = ReturnType<typeof receiptsApi>;
