import type { PartUnit, SystemMode } from '@bmi/shared';
import type { NotificationGateway } from './notifications.js';

/**
 * TASK-305 (specs/design.md 5.42, REQ-INV-009, DEC-181, DEC-182): the Low Stock alert.
 * One notice per movement (keyed by its stock card), per raised reorder point or activation (keyed by
 * the part and its new version) and per Go live (keyed by the audit record and the SKU).
 */

/** One part as the alert of the rule sees it; the quantity is the one after the event. */
export interface LowStockPart {
  id: number;
  sku: string;
  name: string;
  unit: PartUnit;
  quantity: string;
  reorderPoint: string;
  isActive: boolean;
}

/** One card-writing movement: the part after the movement and the quantity before it. */
export interface LowStockMovement {
  cardId: number;
  before: string;
  part: LowStockPart;
}

/** The active, not deleted parts for the Go live sweep, in SKU order. */
export interface LowStockGateway {
  activeParts(): Promise<LowStockPart[]>;
}

export interface LowStockAlerts {
  movements(events: readonly LowStockMovement[]): Promise<void>;
  part(part: LowStockPart, version: number): Promise<void>;
  goLive(auditId: number): Promise<void>;
}

/** The mode read the alert needs: shared with a switch, no row lock for a plain read. */
export interface LowStockModeReader {
  read(options?: {
    lock?: 'share' | 'update';
  }): Promise<{ mode: SystemMode; wentLiveAt: Date | null }>;
}

/** The three gateways the real alert takes from the same unit of work. */
export interface LowStockGateways {
  notifications: NotificationGateway;
  systemMode: LowStockModeReader;
  lowStock: LowStockGateway;
}
