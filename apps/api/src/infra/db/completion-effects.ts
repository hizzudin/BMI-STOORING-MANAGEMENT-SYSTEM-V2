import type { CompletionEffects } from '../../ports/completion-effects.js';
import type { Actor } from '../../core/iam/actions.js';
import type { ModuleCatalog } from '../../ports/registry.js';
import type { TxHandle } from '../../ports/unit-of-work.js';
import { documentChecksum } from '../../core/spk/spk-document-checksum.js';
import { buildSpkDocument } from '../../core/spk/spk-document-model.js';
import { DrizzleSpkDocumentGateway } from './spk-document-gateways.js';
import { DrizzleSpkDocumentSource } from './spk-document-source.js';
import type { DbTransaction } from './unit-of-work.js';

/**
 * TASK-212 (DEC-172 [B2], TX-13): the completion effects of the tasks that own their tables. Only
 * the document snapshot exists now; the vehicle, part, tyre and billing effects arrive with their
 * tasks (TASK-604, TASK-513, TASK-702) and do nothing until then.
 *
 * `freezeSpkDocument` runs after `billCompletedSpk`, inside the completion transaction: it reads the
 * same rows through `spkGateways(tx)`, builds the live model, hashes it, and writes the frozen
 * `spk_documents` row. A throw rolls the whole completion back.
 */
export class DrizzleCompletionEffects implements CompletionEffects {
  constructor(
    private readonly tx: DbTransaction,
    private readonly catalog?: ModuleCatalog,
  ) {}

  async postStockOpnameOnCompletion(_spkId: number, _actor: Actor, _at: Date): Promise<void> {}

  async recalculateVehicleStatus(_vehicleId: number, _at: Date): Promise<void> {}

  async resetPartItems(_spkId: number, _at: Date): Promise<void> {}

  async releaseIssuedTyres(_spkId: number, _at: Date): Promise<void> {}

  async markPurchasedPartsAsIssued(_spkId: number, _at: Date): Promise<void> {}

  async billCompletedSpk(_spkId: number, _at: Date): Promise<void> {}

  async freezeSpkDocument(spkId: number, at: Date): Promise<void> {
    if (!this.catalog) {
      throw new Error('The SPK document freeze needs the module catalog.');
    }
    const source = await new DrizzleSpkDocumentSource(this.tx).read(spkId);
    if (!source) throw new Error(`SPK ${spkId} does not exist.`);
    const model = await buildSpkDocument(source, this.catalog, this.tx as unknown as TxHandle, at);
    model.checksum = documentChecksum(model);
    await new DrizzleSpkDocumentGateway(this.tx).insert({
      spkId,
      snapshot: model,
      templateVersion: model.templateVersion,
      checksum: model.checksum,
      frozenAt: at,
    });
  }
}
