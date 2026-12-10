import { drizzle, type NodePgClient } from 'drizzle-orm/node-postgres';
import { documentChecksum } from '../../core/spk/spk-document-checksum.js';
import { buildSpkDocument } from '../../core/spk/spk-document-model.js';
import type { ModuleCatalog } from '../../ports/registry.js';
import type { TxHandle } from '../../ports/unit-of-work.js';
import { DrizzleSpkDocumentGateway } from './spk-document-gateways.js';
import { DrizzleSpkDocumentSource } from './spk-document-source.js';
import type { DbTransaction } from './unit-of-work.js';

/**
 * I4: the trial and e2e seeds write the frozen `spk_documents` row of a Completed SPK through the
 * same pure builder and checksum as the completion transaction. Without it a Completed SPK has no
 * frozen artifact and the document read is refused (the defensive live path is gone).
 *
 * The seed already runs inside one database transaction, so the embedded drizzle client only
 * borrows the same connection for reads and the insert.
 */
const catalog: ModuleCatalog = {
  executeCapabilityOf: () => null,
  executeCapabilities: () => [],
  hooksOf: () => null,
  documentRowsOf: () => null,
  isImplemented: () => true,
};

export async function seedCompletedDocument(
  client: NodePgClient,
  spkId: number,
  at: Date,
): Promise<void> {
  const db = drizzle(client);
  const tx = db as unknown as DbTransaction;
  const source = await new DrizzleSpkDocumentSource(tx).read(spkId);
  if (!source) throw new Error(`SPK ${spkId} does not exist to freeze its document.`);
  const model = await buildSpkDocument(source, catalog, tx as unknown as TxHandle, at);
  model.checksum = documentChecksum(model);
  await new DrizzleSpkDocumentGateway(tx).insert({
    spkId,
    snapshot: model,
    templateVersion: model.templateVersion,
    checksum: model.checksum,
    frozenAt: at,
  });
}
