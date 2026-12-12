import { testPool } from './database.js';

/** TASK-301: a catalog part with no stock; a SKU on a part line must exist (DEC-124). */
export async function insertPart(sku: string, name = `Part ${sku}`): Promise<string> {
  await testPool().query(
    `INSERT INTO parts_catalog (sku, part_name) VALUES ($1, $2) ON CONFLICT (sku) DO NOTHING`,
    [sku, name],
  );
  return sku;
}
