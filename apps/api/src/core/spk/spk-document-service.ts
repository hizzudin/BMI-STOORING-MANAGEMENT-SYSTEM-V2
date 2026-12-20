import {
  parseStoredDocument,
  renderSpkDocument,
  type SpkDocument,
  type SpkDocumentAction,
  type SpkDocumentV2,
  type SpkDocumentV3,
} from '@bmi/shared';
import type { ModuleCatalog } from '../../ports/registry.js';
import type { SpkDocumentGateway } from '../../ports/spk-documents.js';
import type { SpkGateways } from '../../ports/spks.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { ActionRefusedError, NOT_ALLOWED, type Actor } from '../iam/actions.js';
import { SpkNotFoundError } from './spk-service.js';
import { buildSpkDocument, documentActions } from './spk-document-model.js';

/**
 * I4: a Completed SPK always has its frozen `spk_documents` row; a missing one is a defect, not a
 * reason to print a live document with a freshly computed checksum.
 */
export class SpkDocumentNotFrozenError extends Error {
  constructor() {
    super('This completed SPK has no frozen document.');
    this.name = 'SpkDocumentNotFrozenError';
  }
}

/** The typed document read the route and the web page share (REQ-SPKD-001, DEC-172 [N8]). */
export interface SpkDocumentView {
  model: SpkDocument | SpkDocumentV2 | SpkDocumentV3;
  html: string;
  /** NFR-03: the SPK row version the PDF request must send back. */
  version: number;
  /** The full SHA-256; null until the document is final. */
  checksum: string | null;
  notFinal: boolean;
  templateVersion: number;
  allowedActions: SpkDocumentAction[];
}

type Work = SpkGateways & { documents: SpkDocumentGateway };

/**
 * TASK-212 (DEC-171, DEC-172, REQ-SPKD-002 to REQ-SPKD-008): the document read. `spk.view` is the
 * only capability (DEC-93); a Completed SPK reads its frozen `spk_documents` snapshot, every other
 * status builds the live model. The model is rendered by the one shared template.
 */
export class SpkDocumentService {
  constructor(
    private readonly unitOfWork: UnitOfWork<Work>,
    private readonly catalog: ModuleCatalog,
  ) {}

  async document(actor: Actor, spkId: number, now: Date): Promise<SpkDocumentView> {
    const allowedActions = documentActions(actor.capabilities.has('spk.view'));
    if (allowedActions.length === 0) throw new ActionRefusedError('view', NOT_ALLOWED);
    return this.unitOfWork.run(async (gateways) => {
      const source = await gateways.document.read(spkId);
      if (!source) throw new SpkNotFoundError();
      const stored =
        source.spk.status === 'Completed' ? await gateways.documents.read(spkId) : null;
      if (source.spk.status === 'Completed') {
        if (!stored) throw new SpkDocumentNotFrozenError();
        const model = parseStoredDocument(stored.snapshot, stored.templateVersion);
        return {
          model,
          html: renderSpkDocument(model, stored.templateVersion),
          version: source.spk.version,
          checksum: stored.checksum,
          notFinal: false,
          templateVersion: stored.templateVersion,
          allowedActions,
        };
      }
      const model = await buildSpkDocument(source, this.catalog, gateways.tx, now, null, actor);
      return {
        model,
        html: renderSpkDocument(model, model.templateVersion),
        version: source.spk.version,
        checksum: null,
        notFinal: true,
        templateVersion: model.templateVersion,
        allowedActions,
      };
    });
  }
}
