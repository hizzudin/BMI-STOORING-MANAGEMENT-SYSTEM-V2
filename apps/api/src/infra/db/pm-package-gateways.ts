import type { UnitKind } from '@bmi/shared';
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type {
  PmPackageFields,
  PmPackageGateway,
  PmPackageGateways,
  PmPackageRow,
  PmPackageTask,
} from '../../ports/pm-packages.js';
import { PmPackageCodeTakenError } from '../../ports/pm-packages.js';
import { DrizzleAuditGateway } from './account-gateways.js';
import { DrizzleIdempotencyGateway } from './idempotency-gateway.js';
import { updateWithVersion } from './optimistic-lock.js';
import { pmPackages, pmTasks, vehicleClasses } from './schema/index.js';
import { DrizzleSpkPresetGateway } from './spk-preset-gateways.js';
import { DrizzleVehicleClassLookup } from './vehicle-class-gateways.js';
import type { DbTransaction } from './unit-of-work.js';

const CODE_INDEX = 'uq_pm_packages_code';

/** DEC-165 B2: the loser of two saves to one code gets the 409 sentence, not a database error. */
function isCodeTaken(error: unknown): boolean {
  const cause = (error as { cause?: unknown }).cause ?? error;
  const { code, constraint } = cause as { code?: string; constraint?: string };
  return code === '23505' && constraint === CODE_INDEX;
}

/**
 * TASK-209 (specs/design.md 5.33, DEC-164, DEC-165): §9.5 pm_packages and its ordered pm_tasks in
 * PostgreSQL. `findById` includes inactive packages; a `forUpdate` read locks only `pm_packages`.
 */
export class DrizzlePmPackageGateway implements PmPackageGateway {
  constructor(private readonly tx: DbTransaction) {}

  async list(): Promise<PmPackageRow[]> {
    const rows = await this.select();
    return this.withTasks(rows);
  }

  async findById(id: number, options: { forUpdate?: boolean } = {}): Promise<PmPackageRow | null> {
    if (options.forUpdate) {
      await this.tx
        .select({ id: pmPackages.id })
        .from(pmPackages)
        .where(eq(pmPackages.id, id))
        .for('update');
    }
    const [row] = await this.select(eq(pmPackages.id, id));
    return row ? ((await this.withTasks([row]))[0] ?? null) : null;
  }

  async codeTaken(vehicleClassId: number, code: string, exceptId?: number): Promise<boolean> {
    const [row] = await this.tx
      .select({ id: pmPackages.id })
      .from(pmPackages)
      .where(
        and(
          eq(pmPackages.vehicleClassId, vehicleClassId),
          sql`lower(${pmPackages.code}) = ${code.toLowerCase()}`,
          exceptId === undefined ? undefined : sql`${pmPackages.id} <> ${exceptId}`,
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  async insert(
    vehicleClassId: number,
    fields: PmPackageFields,
    tasks: readonly string[],
  ): Promise<number> {
    try {
      const [row] = await this.tx
        .insert(pmPackages)
        .values({ vehicleClassId, ...fields })
        .returning({ id: pmPackages.id });
      if (!row) throw new Error('pm_packages insert returned no row');
      await this.insertTasks(row.id, tasks);
      return row.id;
    } catch (error) {
      if (isCodeTaken(error)) throw new PmPackageCodeTakenError();
      throw error;
    }
  }

  async update(
    id: number,
    fields: PmPackageFields,
    version: number,
    tasks: readonly string[],
  ): Promise<void> {
    try {
      await updateWithVersion(this.tx, pmPackages, id, version, { ...fields });
      await this.tx.delete(pmTasks).where(eq(pmTasks.packageId, id));
      await this.insertTasks(id, tasks);
    } catch (error) {
      if (isCodeTaken(error)) throw new PmPackageCodeTakenError();
      throw error;
    }
  }

  async setActive(id: number, isActive: boolean, version: number): Promise<void> {
    await updateWithVersion(this.tx, pmPackages, id, version, { isActive });
  }

  private async select(condition?: SQL): Promise<Omit<PmPackageRow, 'tasks'>[]> {
    const rows = await this.tx
      .select({
        id: pmPackages.id,
        code: pmPackages.code,
        name: pmPackages.name,
        vehicleClassId: pmPackages.vehicleClassId,
        vehicleClassName: vehicleClasses.name,
        unitKind: vehicleClasses.unitKind,
        intervalKm: pmPackages.intervalKm,
        intervalDays: pmPackages.intervalDays,
        presetId: pmPackages.presetId,
        isActive: pmPackages.isActive,
        version: pmPackages.version,
      })
      .from(pmPackages)
      .innerJoin(vehicleClasses, eq(vehicleClasses.id, pmPackages.vehicleClassId))
      .where(condition)
      .orderBy(asc(vehicleClasses.name), sql`lower(${pmPackages.code})`, asc(pmPackages.id));
    return rows.map((row) => ({ ...row, unitKind: row.unitKind as UnitKind }));
  }

  private async withTasks(rows: Omit<PmPackageRow, 'tasks'>[]): Promise<PmPackageRow[]> {
    if (rows.length === 0) return [];
    const tasks = await this.tx
      .select({
        id: pmTasks.id,
        packageId: pmTasks.packageId,
        description: pmTasks.description,
      })
      .from(pmTasks)
      .where(
        inArray(
          pmTasks.packageId,
          rows.map((row) => row.id),
        ),
      )
      .orderBy(asc(pmTasks.packageId), asc(pmTasks.sortOrder), asc(pmTasks.id));
    return rows.map((row) => ({
      ...row,
      tasks: tasks
        .filter((task) => task.packageId === row.id)
        .map((task): PmPackageTask => ({ id: task.id, description: task.description })),
    }));
  }

  private async insertTasks(packageId: number, tasks: readonly string[]): Promise<void> {
    if (tasks.length === 0) return;
    await this.tx.insert(pmTasks).values(
      tasks.map((description, index) => ({
        packageId,
        description,
        sortOrder: index + 1,
      })),
    );
  }
}

export const pmPackageGateways = (tx: DbTransaction): PmPackageGateways => ({
  pmPackages: new DrizzlePmPackageGateway(tx),
  vehicleClasses: new DrizzleVehicleClassLookup(tx),
  presets: new DrizzleSpkPresetGateway(tx),
  audit: new DrizzleAuditGateway(tx),
  idempotency: new DrizzleIdempotencyGateway(tx),
});
