import {
  parseDecimal,
  type ConditionField,
  type ConditionFieldRegistry,
  type ConditionLiteral,
} from '@bmi/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { ConditionDataProvider, ConditionValue } from '../../ports/conditions.js';
import type { TxHandle } from '../../ports/unit-of-work.js';
import { spks, vehicleClasses, vehicles } from './schema/index.js';
import type { DbTransaction } from './unit-of-work.js';

// TASK-318 (REQ-ENG-025, DEC-196, DEC-198): read-only condition catalogue and the first providers.
// History, warehouse-scoped stock/cost and module outputs stay registered and report missing until
// their owning task connects the real adapter; no future table is queried here.

const field = (
  key: string,
  label: string,
  type: ConditionField['type'],
  provider: ConditionField['provider'],
  extra: Pick<ConditionField, 'unit' | 'enumValues'> = {},
): ConditionField => ({ key, label, type, provider, ...extra });

export const CORE_CONDITION_FIELDS: readonly ConditionField[] = [
  field('spk.priority', 'Priority', 'enum', 'spk', {
    enumValues: ['Low', 'Normal', 'High', 'Urgent'],
  }),
  field('spk.category', 'Category', 'enum', 'spk', {
    enumValues: ['PM', 'Corrective', 'Tyre', 'Document', 'Other'],
  }),
  field('spk.status', 'SPK status', 'enum', 'spk', {
    enumValues: [
      'Draft',
      'Pending_Approval',
      'Rejected',
      'Active',
      'In_Progress',
      'Pending_Verification',
      'Pending_Amendment',
      'Completed',
      'Cancelled',
    ],
  }),
  field('spk.request_source', 'Request source', 'enum', 'spk', {
    enumValues: [
      'System_PM',
      'Tyre_Alert',
      'Part_Item_Alert',
      'Document_Alert',
      'Breakdown_Report',
      'Part_Check',
      'Manual_Planner',
      'Manual_Admin',
    ],
  }),
  field('spk.requires_downtime', 'Vehicle goes to the workshop', 'boolean', 'spk'),
  field('spk.off_days', 'Vehicle OFF days', 'integer', 'spk', { unit: 'days' }),
  field('vehicle.odometer', 'Odometer', 'integer', 'vehicle', { unit: 'km' }),
  field('vehicle.status', 'Vehicle status', 'enum', 'vehicle', {
    enumValues: ['Active', 'Repair', 'Blocked', 'OFF', 'Inactive'],
  }),
  field('vehicle.unit_kind', 'Vehicle unit kind', 'enum', 'vehicle', {
    enumValues: ['Powered', 'Towed'],
  }),
  field('vehicle.year', 'Vehicle year', 'integer', 'vehicle', { unit: 'year' }),
  field('vehicle.fuel_type', 'Fuel type', 'text', 'vehicle'),
  field('history.part_repair_count', 'Part repair count', 'integer', 'history'),
  field('history.last_part_repair_date', 'Last part repair date', 'date', 'history'),
  field('history.early_failure_count', 'Early failure count', 'integer', 'history'),
  field('history.last_early_failure_at', 'Last early failure', 'datetime', 'history'),
  field('history.completed_spk_count', 'Completed SPK count', 'integer', 'history'),
  field('history.last_completed_at', 'Last completed SPK', 'datetime', 'history'),
  field('cost.parts_total', 'Parts cost', 'money', 'cost', { unit: 'IDR' }),
  field('cost.labor_total', 'Labour cost', 'money', 'cost', { unit: 'IDR' }),
  field('cost.document_total', 'Document cost', 'money', 'cost', { unit: 'IDR' }),
  field('cost.stooring_total', 'Stooring cost', 'money', 'cost', { unit: 'IDR' }),
  field('cost.total', 'Total cost', 'money', 'cost', { unit: 'IDR' }),
];

const BY_KEY = new Map(CORE_CONDITION_FIELDS.map((entry) => [entry.key, entry]));
const DYNAMIC =
  /^(stock|cost)\.([1-9]\d*)\.([A-Z0-9][A-Z0-9-]{0,39})\.(qty_on_hand|reorder_point|average_cost|last_purchase_unit_cost)$/;

function dynamicField(key: string): ConditionField | undefined {
  const match = DYNAMIC.exec(key);
  if (!match) return undefined;
  const [, namespace, warehouse, sku, leaf] = match;
  if (!namespace || !warehouse || !sku || !leaf) return undefined;
  if (namespace === 'stock' && leaf !== 'qty_on_hand' && leaf !== 'reorder_point') return undefined;
  if (namespace === 'cost' && leaf !== 'average_cost' && leaf !== 'last_purchase_unit_cost') {
    return undefined;
  }
  const label =
    leaf === 'qty_on_hand'
      ? 'Quantity on hand'
      : leaf === 'reorder_point'
        ? 'Reorder point'
        : leaf === 'average_cost'
          ? 'Average cost'
          : 'Last purchase unit cost';
  return field(
    key,
    `${label} — Warehouse ${warehouse} / ${sku}`,
    namespace === 'stock' ? 'quantity' : 'money',
    namespace === 'stock' ? 'stock' : 'cost',
  );
}

export const CORE_CONDITION_REGISTRY: ConditionFieldRegistry = {
  list: () => [...CORE_CONDITION_FIELDS],
  resolve: (key) => BY_KEY.get(key) ?? dynamicField(key),
};

const typed = (definition: ConditionField, value: unknown): ConditionValue => {
  if (value === null || value === undefined) return { present: false };
  if (definition.type === 'integer' || definition.type === 'number') {
    const number = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(number)) return { present: false };
    return { present: true, value: { type: definition.type, value: number } };
  }
  if (definition.type === 'boolean') {
    return typeof value === 'boolean'
      ? { present: true, value: { type: 'boolean', value } }
      : { present: false };
  }
  return {
    present: true,
    value: { type: definition.type, value: String(value) as ConditionLiteral },
  };
};

export class DrizzleConditionProvider implements ConditionDataProvider {
  constructor(private readonly db: DbTransaction) {}

  async read(
    spkId: number,
    keys: readonly string[],
    _tx: TxHandle,
  ): Promise<Record<string, ConditionValue>> {
    const result: Record<string, ConditionValue> = {};
    const present = keys.flatMap((key) => {
      const definition = CORE_CONDITION_REGISTRY.resolve(key);
      return definition ? [{ key, definition }] : [];
    });
    const needsRow = present.some(({ definition }) => definition.provider !== 'history');
    let row:
      | {
          priority: string;
          category: string;
          status: string;
          requestSource: string;
          requiresDowntime: boolean;
          offDays: number;
          partsCost: string | null;
          laborCost: string | null;
          documentCost: string | null;
          stooringCost: string | null;
          currentOdometer: number | null;
          vehicleStatus: string | null;
          unitKind: string | null;
          year: number | null;
          fuelType: string | null;
        }
      | undefined;
    if (needsRow) {
      const [found] = await this.db
        .select({
          priority: spks.priority,
          category: spks.category,
          status: spks.status,
          requestSource: spks.requestSource,
          requiresDowntime: spks.requiresDowntime,
          offDays: spks.offDays,
          partsCost: spks.partsCost,
          laborCost: spks.laborCost,
          documentCost: spks.documentCost,
          stooringCost: spks.stooringCost,
          currentOdometer: vehicles.currentOdometer,
          vehicleStatus: vehicles.status,
          unitKind: vehicleClasses.unitKind,
          year: vehicles.year,
          fuelType: vehicles.fuelType,
        })
        .from(spks)
        .innerJoin(vehicles, eq(vehicles.id, spks.vehicleId))
        .innerJoin(vehicleClasses, eq(vehicleClasses.id, vehicles.vehicleClassId))
        .where(and(eq(spks.id, spkId), isNull(spks.deletedAt)));
      row = found;
    }
    for (const { key, definition } of present) {
      if (definition.provider === 'history') {
        result[key] = { present: false };
        continue;
      }
      if (!row) {
        result[key] = { present: false };
        continue;
      }
      let raw: unknown;
      switch (key) {
        case 'spk.priority':
          raw = row.priority;
          break;
        case 'spk.category':
          raw = row.category;
          break;
        case 'spk.status':
          raw = row.status;
          break;
        case 'spk.request_source':
          raw = row.requestSource;
          break;
        case 'spk.requires_downtime':
          raw = row.requiresDowntime;
          break;
        case 'spk.off_days':
          raw = row.offDays;
          break;
        case 'vehicle.odometer':
          raw = row.currentOdometer;
          break;
        case 'vehicle.status':
          raw = row.vehicleStatus;
          break;
        case 'vehicle.unit_kind':
          raw = row.unitKind;
          break;
        case 'vehicle.year':
          raw = row.year;
          break;
        case 'vehicle.fuel_type':
          raw = row.fuelType;
          break;
        case 'cost.parts_total':
          raw = row.partsCost;
          break;
        case 'cost.labor_total':
          raw = row.laborCost;
          break;
        case 'cost.document_total':
          raw = row.documentCost;
          break;
        case 'cost.stooring_total':
          raw = row.stooringCost;
          break;
        case 'cost.total': {
          const total = [row.partsCost, row.laborCost, row.documentCost, row.stooringCost].reduce(
            (sum, value) => sum.plus(parseDecimal(value ?? '0')),
            parseDecimal('0'),
          );
          raw = total.toFixed(2);
          break;
        }
        default:
          raw = undefined;
      }
      result[key] = typed(definition, raw);
    }
    for (const key of keys) {
      if (!(key in result)) result[key] = { present: false };
    }
    return result;
  }
}
