import type { ApiClient } from '@bmi/api-client';
import type {
  ModuleOrderRequest,
  ModuleRenameRequest,
  ModuleStatusChangeRequest,
} from '@bmi/shared';
import { browserApi, settle } from './auth-api';

/**
 * The module registry (REQ-REG-008, DEC-150) through the generated client. NFR-01: each change
 * takes its Idempotency-Key from the screen, so a retry of the same click sends the same key.
 */
export function registryApi(given?: ApiClient) {
  let made: ApiClient | undefined = given;
  const client = () => (made ??= browserApi());
  const path = (code: string) => ({ params: { path: { code } } });
  const headers = (key: string) => ({ headers: { 'Idempotency-Key': key } });
  return {
    list: () => settle(client().GET('/assignment-modules')),
    rename: (code: string, body: ModuleRenameRequest, key: string) =>
      settle(
        client().PATCH('/assignment-modules/{code}', { ...path(code), body, ...headers(key) }),
      ),
    reorder: (body: ModuleOrderRequest, key: string) =>
      settle(client().PUT('/assignment-modules/order', { body, ...headers(key) })),
    deactivate: (code: string, body: ModuleStatusChangeRequest, key: string) =>
      settle(
        client().POST('/assignment-modules/{code}/deactivate', {
          ...path(code),
          body,
          ...headers(key),
        }),
      ),
    activate: (code: string, body: ModuleStatusChangeRequest, key: string) =>
      settle(
        client().POST('/assignment-modules/{code}/activate', {
          ...path(code),
          body,
          ...headers(key),
        }),
      ),
  };
}

export type RegistryApi = ReturnType<typeof registryApi>;
