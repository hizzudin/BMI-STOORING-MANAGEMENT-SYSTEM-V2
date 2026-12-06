import type { ApiClient } from '@bmi/api-client';
import type {
  PmPackageRequest,
  PmPackageStatusRequest,
  PmPackageUpdateRequest,
} from '@bmi/shared';
import { browserApi, settle } from './auth-api';

/**
 * PM packages (TASK-209, REQ-REG-007, DEC-164, DEC-165) through the generated client. NFR-01:
 * each change takes its Idempotency-Key from the screen, so a retry of the same click sends the
 * same key.
 */
export function pmPackagesApi(given?: ApiClient) {
  let made: ApiClient | undefined = given;
  const client = () => (made ??= browserApi());
  const path = (id: number) => ({ params: { path: { id: String(id) } } });
  const headers = (key: string) => ({ headers: { 'Idempotency-Key': key } });
  return {
    list: () => settle(client().GET('/pm-packages')),
    create: (body: PmPackageRequest, key: string) =>
      settle(client().POST('/pm-packages', { body, ...headers(key) })),
    update: (id: number, body: PmPackageUpdateRequest, key: string) =>
      settle(client().PATCH('/pm-packages/{id}', { ...path(id), body, ...headers(key) })),
    deactivate: (id: number, body: PmPackageStatusRequest, key: string) =>
      settle(client().POST('/pm-packages/{id}/deactivate', { ...path(id), body, ...headers(key) })),
    activate: (id: number, body: PmPackageStatusRequest, key: string) =>
      settle(client().POST('/pm-packages/{id}/activate', { ...path(id), body, ...headers(key) })),
  };
}

export type PmPackagesApi = ReturnType<typeof pmPackagesApi>;
