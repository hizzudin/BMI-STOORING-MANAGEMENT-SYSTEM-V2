import type { ApiClient } from '@bmi/api-client';
import type { SpkPresetRenameRequest, SpkPresetRequest } from '@bmi/shared';
import { browserApi, settle } from './auth-api';

/**
 * SPK presets (TASK-208, REQ-REG-003, DEC-162, DEC-163) through the generated client. NFR-01:
 * each change takes its Idempotency-Key from the screen, so a retry of the same click sends the
 * same key. `modules` gives the registry rows the page names the steps by.
 */
export function spkPresetsApi(given?: ApiClient) {
  let made: ApiClient | undefined = given;
  const client = () => (made ??= browserApi());
  const path = (id: number) => ({ params: { path: { id: String(id) } } });
  const headers = (key: string) => ({ headers: { 'Idempotency-Key': key } });
  return {
    list: () => settle(client().GET('/spk-presets')),
    modules: () => settle(client().GET('/assignment-modules')),
    save: (body: SpkPresetRequest, key: string) =>
      settle(client().POST('/spk-presets', { body, ...headers(key) })),
    rename: (id: number, body: SpkPresetRenameRequest, key: string) =>
      settle(client().PATCH('/spk-presets/{id}', { ...path(id), body, ...headers(key) })),
    deactivate: (id: number, key: string) =>
      settle(client().POST('/spk-presets/{id}/deactivate', { ...path(id), ...headers(key) })),
  };
}

export type SpkPresetsApi = ReturnType<typeof spkPresetsApi>;
