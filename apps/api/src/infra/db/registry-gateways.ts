import {
  CompletionSectionSchema,
  ConfigSchemaSchema,
  CreationSchemaSchema,
  NOT_FINAL_SPK_STATUSES,
  ScopeRulesSchema,
  type ConditionFieldDeclaration,
  type Role,
} from '@bmi/shared';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import {
  ModuleNameTakenError,
  type OpenSpks,
  type RegistryGateway,
  type RegistryGateways,
  type StoredModuleRow,
} from '../../ports/registry.js';
import { DrizzleAuditGateway } from './account-gateways.js';
import { DrizzleIdempotencyGateway } from './idempotency-gateway.js';
import { updateWithVersion } from './optimistic-lock.js';
import { assignmentModules } from './schema/index.js';
import type { DbTransaction } from './unit-of-work.js';

const columns = {
  id: assignmentModules.id,
  code: assignmentModules.code,
  name: assignmentModules.name,
  uiComponent: assignmentModules.uiComponent,
  configSchema: assignmentModules.configSchema,
  creationSchema: assignmentModules.creationSchema,
  executorRoles: assignmentModules.executorRoles,
  scopeRules: assignmentModules.scopeRules,
  completionSection: assignmentModules.completionSection,
  costKind: assignmentModules.costKind,
  tracksWorkTime: assignmentModules.tracksWorkTime,
  isActive: assignmentModules.isActive,
  sortOrder: assignmentModules.sortOrder,
  icon: assignmentModules.icon,
  conditionFields: assignmentModules.conditionFields,
  version: assignmentModules.version,
};

interface Selected {
  id: number;
  code: string;
  name: string;
  uiComponent: string;
  configSchema: unknown;
  creationSchema: unknown;
  executorRoles: string[];
  scopeRules: unknown;
  completionSection: unknown;
  costKind: string;
  tracksWorkTime: boolean;
  isActive: boolean;
  sortOrder: number;
  icon: string | null;
  conditionFields: unknown;
  version: number;
}

/** DEC-150: the unique index on lower(name) of migration 0016. */
const NAME_INDEX = 'uq_assignment_modules_name';

/**
 * I3: a legacy row seeded before DEC-172 stored `{}` in `completion_section`; the required section
 * shape is `{ rows: [] }`. The migration backfills it, and this safe default keeps an old row
 * readable even before that migration runs (it otherwise 500s the module list and every composer).
 */
function completionSectionOf(value: unknown): StoredModuleRow['completionSection'] {
  if (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === 0
  ) {
    return { rows: [] };
  }
  return CompletionSectionSchema.parse(value);
}

/** A stored row read with the shared shapes (DEC-149); a row that does not fit is a defect. */
function toRow(row: Selected): StoredModuleRow {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    uiComponent: row.uiComponent,
    configSchema: ConfigSchemaSchema.nullable().parse(row.configSchema),
    creationSchema: CreationSchemaSchema.nullable().parse(row.creationSchema),
    executorRoles: row.executorRoles as Role[],
    scopeRules: ScopeRulesSchema.parse(row.scopeRules),
    completionSection: completionSectionOf(row.completionSection),
    costKind: row.costKind as StoredModuleRow['costKind'],
    tracksWorkTime: row.tracksWorkTime,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    icon: row.icon,
    conditionFields: Array.isArray(row.conditionFields)
      ? (row.conditionFields as ConditionFieldDeclaration[])
      : [],
    version: row.version,
  };
}

function isNameTaken(error: unknown): boolean {
  const cause = (error as { cause?: unknown }).cause ?? error;
  const { code, constraint } = cause as { code?: string; constraint?: string };
  return code === '23505' && constraint === NAME_INDEX;
}

/**
 * TASK-203 and TASK-215: §9.6 assignment_modules for the registry service (specs/design.md 5.26,
 * 5.27). DEC-151 lock rule: rows in id order; writers FOR NO KEY UPDATE, the check for new use
 * FOR SHARE, so neither waits on the key share that inserting a step takes.
 */
export class DrizzleRegistryGateway implements RegistryGateway {
  constructor(private readonly db: DbTransaction) {}

  async list(): Promise<StoredModuleRow[]> {
    const rows = await this.db
      .select(columns)
      .from(assignmentModules)
      .orderBy(asc(assignmentModules.sortOrder), asc(assignmentModules.id));
    return rows.map(toRow);
  }

  /** TASK-207: the composer's palette reads the same rows as the list. */
  rows(): Promise<StoredModuleRow[]> {
    return this.list();
  }

  /** DEC-150, DEC-151: SPKs not Completed or Cancelled and not deleted, each once per module. */
  async openSpks(limit: number, code?: string): Promise<Map<string, OpenSpks>> {
    const { rows } = await this.db.execute<{ module: string; id: string; spk_number: string }>(sql`
      SELECT a.module, s.id, s.spk_number
      FROM spks s JOIN spk_assignments a ON a.spk_id = s.id
      WHERE s.deleted_at IS NULL
        AND s.status::text = ANY(${`{${NOT_FINAL_SPK_STATUSES.join(',')}}`}::text[])
        ${code === undefined ? sql`` : sql`AND a.module = ${code}`}
      GROUP BY a.module, s.id
      ORDER BY s.id DESC`);
    const open = new Map<string, OpenSpks>();
    for (const row of rows) {
      const entry = open.get(row.module) ?? { count: 0, items: [] };
      entry.count += 1;
      if (entry.items.length < limit) {
        entry.items.push({ id: Number(row.id), spkNumber: row.spk_number });
      }
      open.set(row.module, entry);
    }
    return open;
  }

  async lock(code: string): Promise<StoredModuleRow | null> {
    const [row] = await this.db
      .select(columns)
      .from(assignmentModules)
      .where(eq(assignmentModules.code, code))
      .for('no key update');
    return row ? toRow(row) : null;
  }

  async lockAll(): Promise<StoredModuleRow[]> {
    const rows = await this.db
      .select(columns)
      .from(assignmentModules)
      .orderBy(asc(assignmentModules.id))
      .for('no key update');
    return rows.map(toRow);
  }

  async holdForUse(codes: readonly string[]): Promise<StoredModuleRow[]> {
    if (codes.length === 0) return [];
    const rows = await this.db
      .select(columns)
      .from(assignmentModules)
      .where(inArray(assignmentModules.code, [...new Set(codes)]))
      .orderBy(asc(assignmentModules.id))
      .for('share');
    return rows.map(toRow);
  }

  async nameTaken(name: string, exceptId: number): Promise<boolean> {
    const rows = await this.db
      .select({ id: assignmentModules.id })
      .from(assignmentModules)
      .where(
        and(
          sql`lower(${assignmentModules.name}) = lower(${name})`,
          ne(assignmentModules.id, exceptId),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async rename(id: number, name: string, version: number): Promise<StoredModuleRow> {
    try {
      await updateWithVersion(this.db, assignmentModules, id, version, { name });
    } catch (error) {
      if (isNameTaken(error)) throw new ModuleNameTakenError();
      throw error;
    }
    return this.byId(id);
  }

  async setOrder(id: number, sortOrder: number, version: number): Promise<StoredModuleRow> {
    await updateWithVersion(this.db, assignmentModules, id, version, { sortOrder });
    return this.byId(id);
  }

  async setActive(id: number, isActive: boolean, version: number): Promise<StoredModuleRow> {
    await updateWithVersion(this.db, assignmentModules, id, version, { isActive });
    return this.byId(id);
  }

  private async byId(id: number): Promise<StoredModuleRow> {
    const [row] = await this.db
      .select(columns)
      .from(assignmentModules)
      .where(eq(assignmentModules.id, id));
    if (!row) throw new Error(`assignment_modules ${id} vanished inside its own transaction`);
    return toRow(row);
  }
}

export const registryGateways = (tx: DbTransaction): RegistryGateways => ({
  modules: new DrizzleRegistryGateway(tx),
  audit: new DrizzleAuditGateway(tx),
  idempotency: new DrizzleIdempotencyGateway(tx),
});
