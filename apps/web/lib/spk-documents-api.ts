import type { ApiClient } from '@bmi/api-client';
import type { SpkDocumentPdfRequest } from '@bmi/shared';
import { browserApi, settle } from './auth-api';

/**
 * TASK-212 (REQ-SPKD-001, DEC-172 [B3], [S10], NFR-01, NFR-13): the SPK document page reads the
 * server HTML, requests the PDF with the version/checksum on screen and polls its status until the
 * signed link is ready.
 */
export function spkDocumentsApi(given?: ApiClient) {
  let made: ApiClient | undefined = given;
  const client = () => (made ??= browserApi());
  const path = (id: number) => ({ params: { path: { id: String(id) } } });
  return {
    get: (id: number) => settle(client().GET('/spks/{id}/document', path(id))),
    /** NFR-01: the caller keeps one key for the request and its retries. */
    requestPdf: (id: number, body: SpkDocumentPdfRequest, key: string) =>
      settle(
        client().POST('/spks/{id}/document/pdf', {
          ...path(id),
          body,
          headers: { 'Idempotency-Key': key },
        }),
      ),
    pdfStatus: (id: number, jobId: string) =>
      settle(
        client().GET('/spks/{id}/document/pdf/{jobId}', {
          params: { path: { id: String(id), jobId } },
        }),
      ),
  };
}

export type SpkDocumentsApi = ReturnType<typeof spkDocumentsApi>;
