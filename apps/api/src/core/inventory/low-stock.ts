import { isBelowReorder, lowStockNotice, parseDecimal, type Role } from '@bmi/shared';
import type {
  LowStockAlerts,
  LowStockGateways,
  LowStockMovement,
  LowStockPart,
} from '../../ports/low-stock.js';

const RECIPIENTS: readonly Role[] = ['Warehouse_Manager'];

/**
 * TASK-305 (specs/design.md 5.42, REQ-INV-009, DEC-181, DEC-182): the Low Stock alert. It reads the
 * system mode itself with a shared lock (nothing in Setup), takes the recipients once per operation and
 * writes each notice in the caller's transaction with the event's dedupe key.
 */
export class LowStockAlert implements LowStockAlerts {
  constructor(private readonly gateways: LowStockGateways) {}

  async movements(events: readonly LowStockMovement[]): Promise<void> {
    if ((await this.mode()) !== 'Live') return;
    const sendable = events.filter(
      ({ before, part }) =>
        parseDecimal(part.quantity).lt(parseDecimal(before)) && isBelowReorder(part),
    );
    if (sendable.length === 0) return;
    const recipients = await this.recipients();
    for (const { cardId, part } of sendable) {
      await this.send(recipients, part, `low-stock:card:${cardId}`);
    }
  }

  async part(part: LowStockPart, version: number): Promise<void> {
    if ((await this.mode()) !== 'Live' || !isBelowReorder(part)) return;
    const recipients = await this.recipients();
    await this.send(recipients, part, `low-stock:part:${part.id}:${version}`);
  }

  async goLive(auditId: number): Promise<void> {
    if ((await this.mode()) !== 'Live') return;
    const low = (await this.gateways.lowStock.activeParts()).filter(isBelowReorder);
    if (low.length === 0) return;
    const recipients = await this.recipients();
    for (const part of low) {
      await this.send(recipients, part, `low-stock:go-live:${auditId}:${part.sku}`);
    }
  }

  private async mode(): Promise<string> {
    return (await this.gateways.systemMode.read({ lock: 'share' })).mode;
  }

  private recipients(): Promise<number[]> {
    return this.gateways.notifications.activeUsersWithRoles(RECIPIENTS);
  }

  private send(
    recipients: readonly number[],
    part: LowStockPart,
    dedupeKey: string,
  ): Promise<void> {
    const { title, body, link } = lowStockNotice(part);
    return this.gateways.notifications.send(recipients, {
      kind: 'Alert',
      title,
      body,
      linkRecord: link,
      dedupeKey,
    });
  }
}

/** The no-op of the seeds and of tests that do not test the alert. */
export class NoLowStockAlert implements LowStockAlerts {
  async movements(_events: readonly LowStockMovement[]): Promise<void> {}
  async part(_part: LowStockPart, _version: number): Promise<void> {}
  async goLive(_auditId: number): Promise<void> {}
}
