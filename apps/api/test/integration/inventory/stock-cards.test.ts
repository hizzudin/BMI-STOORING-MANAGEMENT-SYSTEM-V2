import pg from 'pg';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PART_MESSAGES } from '../../../src/ports/parts.js';
import { refusal } from './receipt-harness.js';
import { startStockCards, type StockCards } from './stock-card-harness.js';

// TASK-304 (specs/design.md 5.41, REQ-INV-007, DEC-180, NFR-14): the stock card of a part.

let cards: StockCards;
let p: { id: number; sku: string };

beforeAll(async () => {
  cards = await startStockCards();
  p = await cards.example();
});
afterEach(() => {
  process.env['TZ'] = 'UTC';
  vi.restoreAllMocks();
});

/** The document numbers on the page, newest first. */
const numbers = async (query: string) =>
  (await cards.cards(p.id, query)).cards.map((card) => card.documentNumber);

async function examples() {
  expect(await numbers('')).toEqual(['GI-2', 'GRC-2', 'GRC-1', 'GI-1', 'GR-1']);
  expect(await numbers('?from=2026-12-01')).toEqual(['GI-2', 'GRC-2', 'GRC-1', 'GI-1']);
  expect(await numbers('?to=2026-11-30')).toEqual(['GR-1']);
  expect(await numbers('?from=2026-12-01&to=2026-12-05')).toEqual(['GRC-2', 'GRC-1', 'GI-1']);
  expect(await numbers('?from=2026-12-06&to=2026-12-09')).toEqual([]);
}

describe('REQ-INV-007 stock card', () => {
  it('REQ-INV-007 shows every movement, newest first, with document, SPK, vehicle and user', async () => {
    const { spkId, vehicleId, names } = cards;
    const page = await cards.cards(p.id);
    expect(page.pagination).toEqual({ page: 1, pageSize: 20, total: 5, totalPages: 1 });
    expect(page.cards[0]).toEqual({
      id: expect.any(Number),
      date: '2026-12-10',
      type: 'GIR',
      documentNumber: 'GI-2',
      spk: { id: spkId, number: names.number },
      vehicle: { id: vehicleId, plate: names.plate },
      qtyIn: '1.00',
      qtyOut: '0.00',
      balanceAfter: '8.00',
      userName: names.user,
    });
    expect(page.cards[4]).toMatchObject({
      date: '2026-11-30',
      type: 'GR',
      spk: null,
      vehicle: null,
      qtyIn: '10.00',
      balanceAfter: '10.00',
    });
    expect(page.cards[1]).toMatchObject({ type: 'GRC', qtyIn: '0.00', qtyOut: '0.00' });
  });

  it('REQ-INV-007 NFR-14 narrows to a period of WIB days', async () => {
    await examples();
    expect((await cards.cards(p.id, '?from=2026-12-01')).cards.at(-1)?.date).toBe('2026-12-01');
  });

  it('REQ-INV-007 NFR-14 gives the same days when the API runs in WIB', async () => {
    process.env['TZ'] = 'Asia/Jakarta';
    expect(new Date().getTimezoneOffset()).toBe(-420);
    await examples();
  });

  it('REQ-INV-007 NFR-14 sends the bounds to PostgreSQL as UTC', async () => {
    const query = vi.spyOn(pg.Client.prototype, 'query');
    await cards.cards(p.id, '?from=2026-12-01&to=2026-12-05');
    const sent = JSON.stringify(query.mock.calls.map((call) => call.slice(0, 2)));
    expect(sent).toContain('"2026-11-30T17:00:00.000Z"');
    expect(sent).toContain('"2026-12-05T17:00:00.000Z"');
  });

  it('REQ-INV-007 comes in pages, in the order of the ledger', async () => {
    const sku = await cards.part({ unit: 'L' });
    for (let n = 1; n <= 12; n += 1) {
      // The same time for all: the order is that of the cards, not of the clock.
      await cards.receive(sku, '2.5', '2026-12-02 08:00', `GR-${n}`);
    }
    const { id } = await cards.stockOf(sku);
    const first = await cards.cards(id, '?pageSize=10');
    expect(first.pagination).toEqual({ page: 1, pageSize: 10, total: 12, totalPages: 2 });
    expect(first.cards.map((card) => card.documentNumber)).toEqual(
      [12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((n) => `GR-${n}`),
    );
    expect(first.cards[0]).toMatchObject({ qtyIn: '2.50', balanceAfter: '30.00' });
    const second = await cards.cards(id, '?pageSize=10&page=2');
    expect(second.cards.map((card) => card.documentNumber)).toEqual(['GR-2', 'GR-1']);
  });

  it('REQ-INV-007 refuses a wrong date, an unknown part and a role without the capability', async () => {
    const ask = (query: string, who = 'warehouse', id = p.id) =>
      cards.call(who, 'GET', `/parts/${id}/stock-cards${query}`);
    expect((await ask('?from=2026-13-01')).status).toBe(400);
    expect((await ask('?from=2026-12-02&to=2026-12-01')).status).toBe(400);
    expect(await refusal(await ask('', 'warehouse', 999_999))).toEqual([
      404,
      PART_MESSAGES.notFound,
    ]);
    expect((await ask('', 'planner')).status).toBe(403);
  });
});
