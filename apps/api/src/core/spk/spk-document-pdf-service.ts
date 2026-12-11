import {
  renderSpkDocument,
  SPK_DOCUMENT_TEMPLATE_VERSION,
  type SpkDocumentPdfRequest,
  type SpkDocumentPdfResponse,
} from '@bmi/shared';
import { createHash } from 'node:crypto';
import type { ClockPort } from '../../ports/clock.js';
import { ConcurrentUpdateError } from '../../ports/errors.js';
import type { PdfJobs, SpkPdfJobPayload } from '../../ports/pdf-jobs.js';
import type { PdfPort } from '../../ports/pdf.js';
import type { ModuleCatalog } from '../../ports/registry.js';
import type {
  DocumentSource,
  SpkDocumentGateway,
  StoredDocument,
} from '../../ports/spk-documents.js';
import type { SpkGateways } from '../../ports/spks.js';
import { StorageOverwriteError, type StoragePort } from '../../ports/storage.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { ActionRefusedError, NOT_ALLOWED, type Actor } from '../iam/actions.js';
import { SpkNotFoundError } from './spk-service.js';
import { SpkDocumentNotFrozenError } from './spk-document-service.js';
import { buildSpkDocument, documentActions } from './spk-document-model.js';
import { pdfJobId, pdfStorageKey, parsePdfJobId } from './spk-document-pdf.js';

type Work = SpkGateways & { documents: SpkDocumentGateway };

/** The one failure sentence the status route and the web show (DEC-172 [S13]). */
export const PDF_FAILED = 'The PDF could not be prepared. Try again.';

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

interface Plan {
  html: string;
  key: string;
  stored: StoredDocument | null;
}

/**
 * TASK-212 (DEC-171, DEC-172 [B3], [S10], NFR-01, NFR-03, NFR-13): the PDF request, status and the
 * worker's render. A Completed SPK renders its frozen snapshot; a Not-final SPK renders the live
 * model. The object key is deterministic, the write is idempotent (`head` → adopt/skip), the
 * completed key is stored once in `spk_documents`, and a deleted completed object is re-rendered
 * from the snapshot to the same key. The signed link keeps the object private for 15 minutes.
 */
export class SpkDocumentPdfService {
  constructor(
    private readonly unitOfWork: UnitOfWork<Work>,
    private readonly catalog: ModuleCatalog,
    private readonly storage: StoragePort,
    private readonly jobs: PdfJobs,
    private readonly pdf: PdfPort,
    private readonly clock: ClockPort,
    private readonly keyEnv: string,
  ) {}

  /**
   * POST /spks/:id/document/pdf (NFR-01, NFR-03, DEC-172 [S10]). M2: the Idempotency-Key is honoured
   * (DEC-108): the same key and body replay the first answer, the same key with another body is 409.
   * The claim and the store are separate short transactions, so no queue or storage work sits inside
   * a database transaction; a crash between them leaves an empty claim, treated as new on retry.
   */
  async request(
    actor: Actor,
    spkId: number,
    body: SpkDocumentPdfRequest,
    key: { key: string; requestHash: string },
  ): Promise<SpkDocumentPdfResponse> {
    this.requireView(actor);
    const request = { ...key, userId: actor.user.id };
    const claim = await this.unitOfWork.run((gateways) => gateways.idempotency.claim(request));
    if (claim.kind === 'replay' && claim.response.body != null) {
      return claim.response.body as SpkDocumentPdfResponse;
    }
    const response = await this.requestOnce(actor, spkId, body);
    await this.unitOfWork.run((gateways) =>
      gateways.idempotency.store(request, {
        status: response.status === 'ready' ? 200 : 202,
        body: response,
      }),
    );
    return response;
  }

  private async requestOnce(
    actor: Actor,
    spkId: number,
    body: SpkDocumentPdfRequest,
  ): Promise<SpkDocumentPdfResponse> {
    const now = this.clock.now();
    const { source, stored } = await this.read(spkId);
    if (source.spk.version !== body.version) throw new ConcurrentUpdateError();
    if (stored && stored.checksum !== body.checksum) throw new ConcurrentUpdateError();
    const final = source.spk.status === 'Completed';
    const payload: SpkPdfJobPayload = {
      spkId: source.spk.id,
      spkVersion: source.spk.version,
      checksum: stored?.checksum ?? (final ? body.checksum : null),
      templateVersion: stored?.templateVersion ?? SPK_DOCUMENT_TEMPLATE_VERSION,
    };
    const jobId = pdfJobId(payload);
    const key = stored?.pdf?.key ?? pdfStorageKey(payload, this.keyEnv, final);
    const ready = await this.readyIfStored(key, stored, jobId, now);
    if (ready) return ready;
    const info = await this.jobs.enqueue(payload, jobId);
    if (info.status === 'failed') return { status: 'failed', jobId, error: PDF_FAILED };
    const after = await this.readyIfStored(key, stored, jobId, now);
    if (after) return after;
    return info.status === 'rendering'
      ? { status: 'rendering', jobId }
      : { status: 'queued', jobId };
  }

  /** GET /spks/:id/document/pdf/:jobId (DEC-172 [N5]: the SPK and the job are checked again). */
  async status(actor: Actor, spkId: number, jobId: string): Promise<SpkDocumentPdfResponse> {
    this.requireView(actor);
    const parsed = parsePdfJobId(jobId);
    if (!parsed || parsed.spkId !== spkId) throw new SpkNotFoundError();
    const now = this.clock.now();
    const { source, stored } = await this.read(spkId);
    const final = source.spk.status === 'Completed';
    const key =
      stored?.pdf?.key ??
      pdfStorageKey(
        {
          spkId,
          spkVersion: parsed.spkVersion,
          templateVersion: parsed.templateVersion,
        },
        this.keyEnv,
        final,
      );
    const ready = await this.readyIfStored(key, stored, jobId, now);
    if (ready) return ready;
    const info = await this.jobs.status(jobId);
    // DEC-172 [B3]: a completed job whose object is gone is recovered by a new POST.
    if (!info || info.status === 'ready') return { status: 'failed', jobId, error: PDF_FAILED };
    return info.status === 'failed'
      ? { status: 'failed', jobId, error: PDF_FAILED }
      : { status: info.status, jobId };
  }

  /** The worker's processor (DEC-172 [B2]: no PDF work runs inside a DB transaction). */
  async render(payload: SpkPdfJobPayload): Promise<void> {
    const plan = await this.unitOfWork.run(async (gateways): Promise<Plan> => {
      const source = await gateways.document.read(payload.spkId);
      if (!source) throw new SpkNotFoundError();
      if (source.spk.version !== payload.spkVersion) throw new ConcurrentUpdateError();
      const stored =
        source.spk.status === 'Completed' ? await gateways.documents.read(payload.spkId) : null;
      if (source.spk.status === 'Completed' && !stored) throw new SpkDocumentNotFrozenError();
      if (stored && stored.checksum !== payload.checksum) throw new ConcurrentUpdateError();
      // I8/DEC-175: a stored snapshot renders its own version; a live (not-final) document always
      // uses the current template version, so a queued version 1 job never renders the v2 model.
      const templateVersion = stored?.templateVersion ?? SPK_DOCUMENT_TEMPLATE_VERSION;
      const model = stored
        ? stored.snapshot
        : await buildSpkDocument(source, this.catalog, gateways.tx, this.clock.now(), null, null);
      const final = source.spk.status === 'Completed';
      return {
        html: renderSpkDocument(model, templateVersion),
        key: stored?.pdf?.key ?? pdfStorageKey({ ...payload, templateVersion }, this.keyEnv, final),
        stored,
      };
    });

    const digest = await this.persist(plan.key, plan.html);
    if (plan.stored && !plan.stored.pdf) {
      // DEC-172 [B3] [S11]: the three PDF columns are set together exactly once.
      await this.unitOfWork.run((gateways) =>
        gateways.documents.setPdf(payload.spkId, {
          key: plan.key,
          sha256: digest,
          writtenAt: this.clock.now(),
        }),
      );
    }
  }

  /**
   * DEC-172 [B3]: write once. An object already at the key is adopted, so a crash between the write
   * and the DB update, or two workers of the same job, never overwrite the stored artifact.
   */
  private async persist(key: string, html: string): Promise<string> {
    if (await this.storage.head(key)) return sha256(await this.storage.read(key));
    const bytes = await this.pdf.render(html);
    try {
      await this.storage.write(key, bytes, 'application/pdf');
      return sha256(bytes);
    } catch (error) {
      if (!(error instanceof StorageOverwriteError)) throw error;
      // Another worker wrote the same key between the head and the write: adopt its bytes.
      return sha256(await this.storage.read(key));
    }
  }

  /** NFR-13: a ready object gets a fresh 15-minute link; a crashed write is adopted at the DB. */
  private async readyIfStored(
    key: string,
    stored: StoredDocument | null,
    jobId: string,
    now: Date,
  ): Promise<SpkDocumentPdfResponse | null> {
    if (!(await this.storage.head(key))) return null;
    if (stored && !stored.pdf) {
      const digest = sha256(await this.storage.read(key));
      await this.unitOfWork.run((gateways) =>
        gateways.documents.setPdf(stored.spkId, { key, sha256: digest, writtenAt: now }),
      );
    }
    const link = await this.storage.signDownload(key);
    return { status: 'ready', jobId, url: link.url };
  }

  private read(spkId: number): Promise<{ source: DocumentSource; stored: StoredDocument | null }> {
    return this.unitOfWork.run(async (gateways) => {
      const source = await gateways.document.read(spkId);
      if (!source) throw new SpkNotFoundError();
      const stored =
        source.spk.status === 'Completed' ? await gateways.documents.read(spkId) : null;
      if (source.spk.status === 'Completed' && !stored) throw new SpkDocumentNotFrozenError();
      return { source, stored };
    });
  }

  private requireView(actor: Actor): void {
    if (documentActions(actor.capabilities.has('spk.view')).length === 0) {
      throw new ActionRefusedError('view', NOT_ALLOWED);
    }
  }
}
