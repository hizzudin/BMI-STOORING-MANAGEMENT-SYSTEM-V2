import type { SystemMode } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import type { NewNotice } from '../../ports/notifications.js';
import type {
  LowStockGateways,
  LowStockGateway,
  LowStockMovement,
  LowStockPart,
} from '../../ports/low-stock.js';
import { LowStockAlert, NoLowStockAlert } from './low-stock.js';

// TASK-305 (specs/design.md 5.42, REQ-INV-009, DEC-181, DEC-182): the Low Stock alert of one event.

const part = (overrides: Partial<LowStockPart> = {}): LowStockPart => ({
  id: 7,
  sku: 'SKU-1',
  name: 'Oil filter',
  unit: 'pcs',
  quantity: '4.00',
  reorderPoint: '5.00',
  isActive: true,
  ...overrides,
});

const event = (cardId: number, before: string, after = part()): LowStockMovement => ({
  cardId,
  before,
  part: { ...after, quantity: after.quantity },
});

function alert(mode: SystemMode = 'Live', parts: LowStockPart[] = []) {
  const sends: { users: readonly number[]; notice: NewNotice }[] = [];
  const recipients: (readonly string[])[] = [];
  const locks: unknown[] = [];
  const activeCalls: number[] = [];
  const systemMode: LowStockGateways['systemMode'] = {
    read: (options) => {
      locks.push(options);
      return Promise.resolve({ mode, wentLiveAt: null });
    },
  };
  const notifications = {
    activeUsersWithRoles: (roles: readonly string[]) => {
      recipients.push(roles);
      return Promise.resolve([11, 22]);
    },
    send: (users: readonly number[], notice: NewNotice) => {
      sends.push({ users, notice });
      return Promise.resolve();
    },
  } as unknown as LowStockGateways['notifications'];
  const lowStock: LowStockGateway = {
    activeParts: () => {
      activeCalls.push(1);
      return Promise.resolve(parts);
    },
  };
  return {
    service: new LowStockAlert({ notifications, systemMode, lowStock }),
    sends,
    recipients,
    locks,
    activeCalls,
  };
}

describe('REQ-INV-009 LowStockAlert of a movement (DEC-181, DEC-182)', () => {
  it('REQ-INV-009 a reducing movement that leaves the part low sends the notice to the Warehouse Managers with its card key', async () => {
    const fake = alert();
    await fake.service.movements([event(41, '6.00')]);
    expect(fake.locks).toEqual([{ lock: 'share' }]);
    expect(fake.recipients).toEqual([['Warehouse_Manager']]);
    expect(fake.sends).toEqual([
      {
        users: [11, 22],
        notice: {
          kind: 'Alert',
          title: 'Low stock: Oil filter',
          body: 'SKU: SKU-1 · Quantity: 4 pcs · Reorder point: 5 pcs',
          linkRecord: '/inventory/7',
          dedupeKey: 'low-stock:card:41',
        },
      },
    ]);
  });

  it('REQ-INV-009 a rise, a price-only movement, reorder point 0, an inactive part and a part above the limit send none', async () => {
    const fake = alert();
    await fake.service.movements([
      { cardId: 1, before: '3.00', part: part({ quantity: '6.00', reorderPoint: '5.00' }) },
      { cardId: 2, before: '6.00', part: part({ quantity: '6.00', reorderPoint: '5.00' }) },
      { cardId: 3, before: '3.00', part: part({ quantity: '2.00', reorderPoint: '0.00' }) },
      { cardId: 4, before: '3.00', part: part({ quantity: '2.00', isActive: false }) },
      { cardId: 5, before: '7.00', part: part({ quantity: '6.00' }) },
    ]);
    expect(fake.sends).toEqual([]);
    expect(fake.recipients).toEqual([]);
    expect(fake.locks).toEqual([{ lock: 'share' }]);
  });

  it('REQ-INV-009 tells a part at 0, and the stored reorder point is printed', async () => {
    const fake = alert();
    await fake.service.movements([
      event(8, '1.00', part({ quantity: '0.00', reorderPoint: '5.00' })),
    ]);
    expect(fake.sends[0]?.notice.body).toBe('SKU: SKU-1 · Quantity: 0 pcs · Reorder point: 5 pcs');
  });

  it('REQ-INV-009 two reducing movements of one SKU send two notices with their two card keys and the recipients are read once', async () => {
    const fake = alert();
    await fake.service.movements([
      event(101, '5.00'),
      event(102, '4.00', part({ quantity: '3.00' })),
    ]);
    expect(fake.sends.map(({ notice }) => notice.dedupeKey)).toEqual([
      'low-stock:card:101',
      'low-stock:card:102',
    ]);
    expect(fake.recipients).toHaveLength(1);
  });

  it('REQ-INV-009 five events send five notices and the recipients are read once', async () => {
    const fake = alert();
    await fake.service.movements([
      event(1, '6.00'),
      event(2, '6.00', part({ sku: 'SKU-2' })),
      event(3, '6.00', part({ sku: 'SKU-3' })),
      event(4, '6.00', part({ sku: 'SKU-4' })),
      event(5, '6.00', part({ sku: 'SKU-5' })),
    ]);
    expect(fake.sends).toHaveLength(5);
    expect(fake.recipients).toHaveLength(1);
  });

  it('REQ-INV-009 no notice is sent in Setup and no recipient is read', async () => {
    const fake = alert('Setup');
    await fake.service.movements([event(1, '6.00')]);
    expect(fake.locks).toEqual([{ lock: 'share' }]);
    expect(fake.recipients).toEqual([]);
    expect(fake.sends).toEqual([]);
  });

  it('REQ-INV-009 low, then above the limit, then low again sends a new notice with a new card key', async () => {
    const fake = alert();
    await fake.service.movements([event(1, '6.00', part({ quantity: '4.00' }))]);
    await fake.service.movements([event(2, '4.00', part({ quantity: '8.00' }))]);
    await fake.service.movements([event(3, '8.00', part({ quantity: '3.00' }))]);
    expect(fake.sends.map(({ notice }) => notice.dedupeKey)).toEqual([
      'low-stock:card:1',
      'low-stock:card:3',
    ]);
  });

  it('REQ-INV-009 the fractions use the decimal rule (2,5 L against 2,5 L)', async () => {
    const fake = alert();
    await fake.service.movements([
      event(1, '3.00', part({ quantity: '2.50', reorderPoint: '2.50', unit: 'L' })),
    ]);
    expect(fake.sends[0]?.notice.body).toBe('SKU: SKU-1 · Quantity: 2,5 L · Reorder point: 2,5 L');
  });
});

describe('REQ-INV-009 LowStockAlert of a part write (DEC-182)', () => {
  it('REQ-INV-009 part(part, version) sends with the part key only when the part is low and Live', async () => {
    const fake = alert();
    await fake.service.part(part(), 9);
    expect(fake.sends[0]?.notice.dedupeKey).toBe('low-stock:part:7:9');
    expect(fake.sends[0]?.notice.linkRecord).toBe('/inventory/7');
    expect(fake.recipients).toHaveLength(1);

    const high = alert();
    await high.service.part(part({ quantity: '6.00' }), 9);
    expect(high.sends).toEqual([]);
    expect(high.recipients).toEqual([]);

    const inactive = alert();
    await inactive.service.part(part({ isActive: false }), 9);
    expect(inactive.sends).toEqual([]);

    const setup = alert('Setup');
    await setup.service.part(part(), 9);
    expect(setup.sends).toEqual([]);
    expect(setup.recipients).toEqual([]);
  });
});

describe('REQ-INV-009 LowStockAlert of a Go live (DEC-181, DEC-182)', () => {
  it('REQ-INV-009 goLive filters activeParts with isBelowReorder and keys each notice by the audit record and SKU', async () => {
    const fake = alert('Live', [
      part({ sku: 'SKU-0', quantity: '0.00', reorderPoint: '5.00' }),
      part({ sku: 'SKU-LIMIT', quantity: '5.00', reorderPoint: '5.00' }),
      part({ sku: 'SKU-ABOVE', quantity: '6.00', reorderPoint: '5.00' }),
      part({ sku: 'SKU-NONE', quantity: '0.00', reorderPoint: '0.00' }),
      part({ sku: 'SKU-OFF', quantity: '0.00', reorderPoint: '5.00', isActive: false }),
    ]);
    await fake.service.goLive(99);
    expect(fake.activeCalls).toHaveLength(1);
    expect(fake.recipients).toHaveLength(1);
    expect(fake.locks).toEqual([{ lock: 'share' }]);
    expect(fake.sends.map(({ notice }) => notice.dedupeKey)).toEqual([
      'low-stock:go-live:99:SKU-0',
      'low-stock:go-live:99:SKU-LIMIT',
    ]);
  });

  it('REQ-INV-009 goLive sends nothing in Setup and reads no part', async () => {
    const setup = alert('Setup', [part({ quantity: '0.00' })]);
    await setup.service.goLive(99);
    expect(setup.activeCalls).toEqual([]);
    expect(setup.sends).toEqual([]);
    expect(setup.recipients).toEqual([]);
  });

  it('REQ-INV-009 goLive with no low part reads no recipient and sends nothing', async () => {
    const none = alert('Live', [part({ quantity: '6.00', reorderPoint: '5.00' })]);
    await none.service.goLive(99);
    expect(none.sends).toEqual([]);
    expect(none.recipients).toEqual([]);
  });
});

describe('REQ-INV-009 NoLowStockAlert', () => {
  it('REQ-INV-009 sends nothing for a movement, a part write or a Go live', async () => {
    const none = new NoLowStockAlert();
    await expect(none.movements([event(1, '6.00')])).resolves.toBeUndefined();
    await expect(none.part(part(), 1)).resolves.toBeUndefined();
    await expect(none.goLive(1)).resolves.toBeUndefined();
  });
});
