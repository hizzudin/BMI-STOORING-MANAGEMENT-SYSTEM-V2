import type { ApiClient } from '@bmi/api-client';
import type { AccessHistoryQuery, AuditLogExportQuery, AuditLogQuery } from '@bmi/shared';
import { browserApi, settle } from './auth-api';
import { exportedFile } from './export-file';

/** The Audit log (REQ-IAM-007, DEC-131), its export (DEC-74) and Access history through the client. */
export function auditApi(given?: ApiClient) {
  let made: ApiClient | undefined = given;
  const client = () => (made ??= browserApi());
  return {
    list: (query?: Partial<AuditLogQuery>) =>
      settle(client().GET('/audit-logs', { params: { query } })),
    detail: (id: number) =>
      settle(client().GET('/audit-logs/{id}', { params: { path: { id: String(id) } } })),
    /** The file under the filters, named as the server names it. */
    exportFile: (query: AuditLogExportQuery) =>
      exportedFile(
        client().GET('/audit-logs/export', { params: { query }, parseAs: 'blob' }),
        `audit-log.${query.format}`,
      ),
    accessHistory: (query?: Partial<AccessHistoryQuery>) =>
      settle(client().GET('/access-history', { params: { query } })),
  };
}

export type AuditApi = ReturnType<typeof auditApi>;
