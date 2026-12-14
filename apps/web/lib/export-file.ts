import { settle, type Outcome } from './auth-api';

/** A file the API made, with the name the API gave it (DEC-74). */
export interface DownloadFile {
  blob: Blob;
  fileName: string;
}

const FILE_NAME = /filename="([^"]+)"/;

/** The file of an export route; `fallbackName` only when the answer names none. */
export async function exportedFile(
  call: Promise<{ data?: unknown; error?: unknown; response: Response }>,
  fallbackName: string,
): Promise<Outcome<DownloadFile>> {
  let fileName = fallbackName;
  const outcome = await settle(
    call.then((answer) => {
      fileName =
        FILE_NAME.exec(answer.response.headers.get('content-disposition') ?? '')?.[1] ?? fileName;
      return answer;
    }),
  );
  return outcome.ok ? { ok: true, data: { blob: outcome.data as Blob, fileName } } : outcome;
}
