import type { SpkDocumentGateway } from '../../ports/spk-documents.js';
import type { SpkGateways } from '../../ports/spks.js';
import { DrizzleSpkDocumentGateway } from './spk-document-gateways.js';
import { spkGateways } from './spk-gateways.js';
import type { DbTransaction } from './unit-of-work.js';

/**
 * TASK-212 (DEC-172): the SPK reads and the `spk_documents` rows share one transaction, so the
 * document service and the completion freeze read and write the same consistent state.
 */
export type SpkDocumentWorkGateways = SpkGateways & { documents: SpkDocumentGateway };

export const spkDocumentWorkGateways = (tx: DbTransaction): SpkDocumentWorkGateways => ({
  ...spkGateways(tx),
  documents: new DrizzleSpkDocumentGateway(tx),
});
