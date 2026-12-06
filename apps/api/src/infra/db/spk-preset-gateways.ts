import { StepConfigSchema, type ComposerStep, type Role, type SpkCategory } from '@bmi/shared';
import { sql, type SQL } from 'drizzle-orm';
import type {
  PresetRow,
  SpkPresetGateway,
  SpkPresetGateways,
  StoredPreset,
} from '../../ports/spk-presets.js';
import { DrizzleAuditGateway } from './account-gateways.js';
import { DrizzleIdempotencyGateway } from './idempotency-gateway.js';
import { DrizzleRegistryGateway } from './registry-gateways.js';
import { spkPresets, spkPresetSteps } from './schema/index.js';
import type { DbTransaction } from './unit-of-work.js';

/**
 * TASK-208 (specs/design.md 5.32, DEC-162, DEC-163): the presets in PostgreSQL. A family is the
 * rows of one `lower(name)` that are not soft-deleted; written in SQL, as the newest-per-family
 * reads and the advisory lock have no query-builder form.
 */

// A type, not an interface: `execute` wants an index-compatible row.
type RawPreset = {
  id: string;
  name: string;
  category: string;
  requires_downtime: boolean;
  version: number;
  is_active: boolean;
  created_by: string;
};

const COLUMNS = sql.raw(
  'p.id, p.name, p.category, p.requires_downtime, p.version, p.is_active, p.created_by',
);

const toRow = (raw: RawPreset): PresetRow => ({
  id: Number(raw.id),
  name: raw.name,
  category: raw.category as SpkCategory,
  requiresDowntime: raw.requires_downtime,
  version: raw.version,
  isActive: raw.is_active,
  createdBy: Number(raw.created_by),
});

export class DrizzleSpkPresetGateway implements SpkPresetGateway {
  constructor(private readonly tx: DbTransaction) {}

  async holdForReference(id: number): Promise<{ row: PresetRow; newest: PresetRow } | null> {
    const [row] = await this.rows(
      sql`SELECT ${COLUMNS} FROM spk_presets p WHERE p.id = ${id} AND p.deleted_at IS NULL FOR SHARE`,
    );
    if (!row) return null;
    // A second statement: under READ COMMITTED it sees a version committed while the first waited.
    const [newest] = await this.rows(
      sql`SELECT ${COLUMNS} FROM spk_presets p
          WHERE lower(p.name) = lower(${row.name}) AND p.deleted_at IS NULL
          ORDER BY p.version DESC LIMIT 1 FOR SHARE`,
    );
    return { row, newest: newest ?? row };
  }

  async newestOf(id: number): Promise<PresetRow | null> {
    const [row] = await this.rows(
      sql`SELECT ${COLUMNS} FROM spk_presets o
          JOIN spk_presets p ON lower(p.name) = lower(o.name) AND p.deleted_at IS NULL
          WHERE o.id = ${id} AND o.deleted_at IS NULL
          ORDER BY p.version DESC LIMIT 1`,
    );
    return row ?? null;
  }

  async choices(alsoIds: readonly number[]): Promise<PresetRow[]> {
    const named =
      alsoIds.length === 0
        ? sql``
        : sql`OR lower(p.name) IN (SELECT lower(o.name) FROM spk_presets o WHERE o.id IN (${this.idList(alsoIds)}))`;
    return this.rows(
      sql`SELECT * FROM (${this.newestSql()}) p WHERE p.is_active ${named} ORDER BY lower(p.name), p.id`,
    );
  }

  async list(): Promise<StoredPreset[]> {
    const rows = await this.newest();
    if (rows.length === 0) return [];
    const ids = sql.join(
      rows.map((row) => sql`${row.id}`),
      sql`, `,
    );
    const { rows: steps } = await this.tx.execute<{
      preset_id: string;
      sequence_no: number;
      module: string;
      step_config: unknown;
      is_optional: boolean;
      executor_roles: string;
      verifier_role: string;
    }>(
      sql`SELECT preset_id, sequence_no, module, step_config, is_optional,
                 executor_roles::text AS executor_roles, verifier_role
          FROM ${spkPresetSteps} WHERE preset_id IN (${ids}) ORDER BY preset_id, sequence_no`,
    );
    const { rows: users } = await this.tx.execute<{ id: string; name: string; family: string }>(
      sql`SELECT d.id, d.name, lower(p.name) AS family
          FROM document_types d JOIN spk_presets p ON p.id = d.preset_id
          WHERE d.is_active ORDER BY d.name, d.id`,
    );
    // TASK-209, DEC-164 (3), DEC-165 S6: an inactive package still names the preset.
    const { rows: packages } = await this.tx.execute<{ id: string; name: string; family: string }>(
      sql`SELECT p.id, p.package_name AS name, lower(pr.name) AS family
          FROM pm_packages p JOIN spk_presets pr ON pr.id = p.preset_id
          ORDER BY p.package_name, p.id`,
    );
    return rows.map((row) => ({
      ...row,
      steps: steps
        .filter((s) => Number(s.preset_id) === row.id)
        .map((s) => {
          const { options, details } = StepConfigSchema.parse(s.step_config);
          return {
            sequenceNo: s.sequence_no,
            module: s.module,
            executorRoles: parseRoles(s.executor_roles),
            verifierRole: s.verifier_role as ComposerStep['verifierRole'],
            isOptional: s.is_optional,
            options,
            details,
          };
        }),
      usedBy: [
        ...users
          .filter((user) => user.family === row.name.toLowerCase())
          .map((user) => ({
            kind: 'Document type' as const,
            id: Number(user.id),
            name: user.name,
          })),
        ...packages
          .filter((used) => used.family === row.name.toLowerCase())
          .map((used) => ({
            kind: 'PM package' as const,
            id: Number(used.id),
            name: used.name,
          })),
      ],
    }));
  }

  async lockFamily(name: string): Promise<PresetRow[]> {
    await this.tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended('spk_preset:' || lower(${name}), 0))`,
    );
    const rows = await this.rows(
      sql`SELECT ${COLUMNS} FROM spk_presets p
          WHERE lower(p.name) = lower(${name}) AND p.deleted_at IS NULL
          ORDER BY p.id FOR UPDATE`,
    );
    return rows.sort((a, b) => a.version - b.version);
  }

  async findNewest(id: number): Promise<PresetRow | null> {
    const newest = await this.newestOf(id);
    return newest?.id === id ? newest : null;
  }

  async insertVersion(
    row: Omit<PresetRow, 'id' | 'isActive'>,
    steps: readonly ComposerStep[],
  ): Promise<number> {
    const [inserted] = await this.tx
      .insert(spkPresets)
      .values({
        name: row.name,
        category: row.category,
        requiresDowntime: row.requiresDowntime,
        version: row.version,
        createdBy: row.createdBy,
      })
      .returning({ id: spkPresets.id });
    if (!inserted) throw new Error('spk_presets insert returned no row');
    await this.tx.insert(spkPresetSteps).values(
      steps.map((step, index) => ({
        presetId: inserted.id,
        sequenceNo: index + 1,
        module: step.module,
        executorRoles: [...step.executorRoles],
        verifierRole: step.verifierRole,
        isOptional: step.isOptional,
        stepConfig: { options: step.options, details: step.details },
      })),
    );
    return inserted.id;
  }

  async rename(ids: readonly number[], name: string): Promise<void> {
    await this.tx.execute(
      sql`UPDATE spk_presets SET name = ${name}, updated_at = now() WHERE id IN (${this.idList(ids)})`,
    );
  }

  async deactivate(ids: readonly number[]): Promise<void> {
    await this.tx.execute(
      sql`UPDATE spk_presets SET is_active = false, updated_at = now() WHERE id IN (${this.idList(ids)})`,
    );
  }

  async moveReferences(fromIds: readonly number[], toId: number): Promise<number[]> {
    if (fromIds.length === 0) return [];
    const { rows } = await this.tx.execute<{ id: string }>(
      sql`UPDATE document_types SET preset_id = ${toId}, updated_at = now()
          WHERE preset_id IN (${this.idList(fromIds)}) RETURNING id`,
    );
    return rows.map((row) => Number(row.id)).sort((a, b) => a - b);
  }

  /** TASK-209, DEC-164 (3), DEC-165 S6: the PM packages that named an older version now name the new one. */
  async movePackageReferences(fromIds: readonly number[], toId: number): Promise<number[]> {
    if (fromIds.length === 0) return [];
    const { rows } = await this.tx.execute<{ id: string }>(
      sql`UPDATE pm_packages SET preset_id = ${toId}, updated_at = now()
          WHERE preset_id IN (${this.idList(fromIds)}) RETURNING id`,
    );
    return rows.map((row) => Number(row.id)).sort((a, b) => a - b);
  }

  private newestSql(): SQL {
    return sql`SELECT DISTINCT ON (lower(p.name)) ${COLUMNS} FROM spk_presets p
               WHERE p.deleted_at IS NULL ORDER BY lower(p.name), p.version DESC`;
  }

  private async newest(): Promise<PresetRow[]> {
    const rows = await this.rows(this.newestSql());
    return rows.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  }

  private idList(ids: readonly number[]): SQL {
    return sql.join(
      ids.map((id) => sql`${id}`),
      sql`, `,
    );
  }

  private async rows(query: SQL): Promise<PresetRow[]> {
    const { rows } = await this.tx.execute<RawPreset>(query);
    return rows.map(toRow);
  }
}

/** A role_t[] read as text: `{Mechanic,Driver}`. */
const parseRoles = (text: string): Role[] =>
  text === '{}' ? [] : (text.slice(1, -1).split(',') as Role[]);

export const spkPresetGateways = (tx: DbTransaction): SpkPresetGateways => ({
  presets: new DrizzleSpkPresetGateway(tx),
  modules: new DrizzleRegistryGateway(tx),
  audit: new DrizzleAuditGateway(tx),
  idempotency: new DrizzleIdempotencyGateway(tx),
});
