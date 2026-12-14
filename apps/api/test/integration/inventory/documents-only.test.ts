import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { testPool } from '../harness/database.js';
import { startStockCards, type StockCards } from './stock-card-harness.js';

// TASK-304 (specs/design.md 5.41, REQ-INV-006, BR-06): stock changes only through a document. The rule
// was built with the ledger (TASK-301, TASK-316); these tests prove it under its requirement.

const SRC = join(import.meta.dirname, '../../../src');
const LEDGER = join('infra', 'db', 'stock-ledger-gateway.ts');
/** Test and trial data, and the definition of the tables. */
const NOT_THE_API = [
  join('infra', 'db', 'schema', 'index.ts'),
  join('infra', 'db', 'e2e-database-cli.ts'),
];

/** Whether the code writes a stock card, or the stock or the average cost of a part. */
const writesStock = (code: string): boolean =>
  [
    /insert\(\s*stockCards\b/,
    /insert\s+into\s+stock_cards\b/i,
    /\bupdate\s+parts_catalog\b[\s\S]{0,400}?\b(stock_qty|average_cost)\s*=/i,
    /\b(partsCatalog)\b[\s\S]{0,200}?\{[^}]*\b(stockQty|averageCost)\s*:(?!\s*partsCatalog\.)/,
  ].some((pattern) => pattern.test(code));

let cards: StockCards;
let sku = '';

beforeAll(async () => {
  cards = await startStockCards();
  sku = (await cards.example()).sku;
});

describe('REQ-INV-006 stock changes only through a document', () => {
  it('REQ-INV-006 BR-06 only the stock ledger writes stock', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(
      (file) => /\.ts$/.test(file) && !/\.spec\.ts$/.test(file) && !NOT_THE_API.includes(file),
    );
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((file) => writesStock(readFileSync(join(SRC, file), 'utf8')))).toEqual([
      LEDGER,
    ]);
  });

  it.each([
    'tx.insert(stockCards).values({})',
    'sql`INSERT INTO stock_cards (sku) VALUES (1)`',
    'sql`UPDATE parts_catalog SET updated_at = now(), stock_qty = 5`',
    'tx.update(partsCatalog).set({ stockQty: "5" })',
    'updateWithVersion(tx, partsCatalog, id, version, { averageCost: cost })',
  ])('REQ-INV-006 the scan finds %s', (planted) => {
    expect(writesStock(planted)).toBe(true);
  });

  it('REQ-INV-006 a part request with a quantity or a cost is refused', async () => {
    const fields = {
      sku: 'NO-DOC-1',
      name: 'No document',
      category: 'Other',
      unit: 'pcs',
      brand: null,
      reorderPoint: '0',
      rack: null,
    };
    for (const extra of [{ quantity: '5' }, { averageCost: '100' }]) {
      const answer = await cards.call('warehouse', 'POST', '/parts', { ...fields, ...extra });
      expect(answer.status).toBe(400);
    }
    expect((await cards.call('warehouse', 'POST', '/parts', fields)).status).toBe(201);
  });

  it.each(['stock_qty = stock_qty + 1', 'average_cost = average_cost + 1'])(
    'REQ-INV-006 BR-06 a direct change of the stock fails: %s',
    async (change) => {
      const before = await cards.stockOf(sku);
      await expect(
        testPool().query(`UPDATE parts_catalog SET ${change} WHERE sku = $1`, [sku]),
      ).rejects.toThrow();
      expect(await cards.stockOf(sku)).toEqual(before);
    },
  );

  it('REQ-INV-006 BR-06 a card without a document is refused', async () => {
    await expect(
      testPool().query(
        `INSERT INTO stock_cards (sku, transaction_type, reference_doc_id, qty_in, balance_after, unit_cost, average_after, user_id)
         VALUES ($1, 'SA', NULL, 1, 9, 100, 100, $2)`,
        [sku, cards.warehouseId],
      ),
    ).rejects.toThrow(/reference_doc_id/);
  });
});
