import { describe, expect, it } from 'vitest';
import { testPool } from '../harness/database.js';

// TASK-209 (REQ-REG-007, DEC-70, DEC-164, DEC-165): migration 0020 creates the three PM tables of
// §9.5, with the optimistic lock, the nullable preset and the case-insensitive code per class.

const columns = async (table: string) => {
  const { rows } = await testPool().query<{
    column_name: string;
    data_type: string;
    is_nullable: string;
    column_default: string | null;
  }>(
    `SELECT column_name, data_type, is_nullable, column_default
     FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`,
    [table],
  );
  return rows;
};

describe('DEC-164 migration 0020 pm_packages', () => {
  it('DEC-164 creates pm_packages with the optimistic lock and every NOT NULL of §9.5', async () => {
    const rows = await columns('pm_packages');
    const byName = Object.fromEntries(rows.map((row) => [row.column_name, row]));
    expect(byName.id).toMatchObject({ data_type: 'bigint', is_nullable: 'NO' });
    expect(byName.created_at).toMatchObject({
      data_type: 'timestamp without time zone',
      is_nullable: 'NO',
    });
    expect(byName.updated_at).toMatchObject({ is_nullable: 'YES' });
    expect(byName.version).toMatchObject({ data_type: 'integer', is_nullable: 'NO' });
    expect(byName.vehicle_class_id).toMatchObject({ data_type: 'bigint', is_nullable: 'NO' });
    expect(byName.package_code).toMatchObject({
      data_type: 'character varying',
      is_nullable: 'NO',
    });
    expect(byName.package_name).toMatchObject({
      data_type: 'character varying',
      is_nullable: 'NO',
    });
    expect(byName.interval_km).toMatchObject({ data_type: 'integer', is_nullable: 'YES' });
    expect(byName.interval_days).toMatchObject({ data_type: 'integer', is_nullable: 'NO' });
    expect(byName.preset_id).toMatchObject({ data_type: 'bigint', is_nullable: 'YES' });
    expect(byName.is_active).toMatchObject({ data_type: 'boolean', is_nullable: 'NO' });
  });

  it('DEC-164 makes the code unique per class regardless of case', async () => {
    const { rows } = await testPool().query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE tablename = 'pm_packages' AND indexname = 'uq_pm_packages_code'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.indexdef).toContain('UNIQUE INDEX');
    expect(rows[0]?.indexdef).toContain('lower');
    expect(rows[0]?.indexdef).toContain('package_code');
    expect(rows[0]?.indexdef).toContain('vehicle_class_id');
  });

  it('DEC-164 DEC-165 keeps every NOT NULL of pm_tasks', async () => {
    const byName = Object.fromEntries(
      (await columns('pm_tasks')).map((row) => [row.column_name, row]),
    );
    expect(byName.package_id).toMatchObject({ data_type: 'bigint', is_nullable: 'NO' });
    expect(byName.task_description).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
    expect(byName.sort_order).toMatchObject({ data_type: 'integer', is_nullable: 'NO' });
  });

  it('DEC-164 creates vehicle_pm_schedule as §9.5, unique per vehicle and package', async () => {
    const byName = Object.fromEntries(
      (await columns('vehicle_pm_schedule')).map((row) => [row.column_name, row]),
    );
    expect(byName.vehicle_id).toMatchObject({ data_type: 'bigint', is_nullable: 'NO' });
    expect(byName.package_id).toMatchObject({ data_type: 'bigint', is_nullable: 'NO' });
    expect(byName.last_done_odometer).toMatchObject({ data_type: 'integer', is_nullable: 'NO' });
    expect(byName.last_done_date).toMatchObject({ data_type: 'date', is_nullable: 'NO' });
    expect(byName.next_due_km).toMatchObject({ data_type: 'integer', is_nullable: 'NO' });
    expect(byName.next_due_date).toMatchObject({ data_type: 'date', is_nullable: 'NO' });
    const { rows } = await testPool().query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE tablename = 'vehicle_pm_schedule'`,
    );
    expect(
      rows.some((row) => row.indexdef.includes('UNIQUE') && row.indexdef.includes('vehicle_id')),
    ).toBe(true);
  });

  it('DEC-164 every foreign key is ON DELETE RESTRICT to the table §9.5 names', async () => {
    const { rows } = await testPool().query<{
      table_name: string;
      column_name: string;
      target: string;
      on_delete: string;
    }>(
      `SELECT kcu.table_name, kcu.column_name, ccu.table_name AS target, rc.delete_rule AS on_delete
       FROM information_schema.key_column_usage kcu
       JOIN information_schema.referential_constraints rc ON rc.constraint_name = kcu.constraint_name
       JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = kcu.constraint_name
       WHERE kcu.table_name IN ('pm_packages', 'pm_tasks', 'vehicle_pm_schedule')
       ORDER BY kcu.table_name, kcu.column_name`,
    );
    expect(rows).toEqual([
      {
        table_name: 'pm_packages',
        column_name: 'preset_id',
        target: 'spk_presets',
        on_delete: 'RESTRICT',
      },
      {
        table_name: 'pm_packages',
        column_name: 'vehicle_class_id',
        target: 'vehicle_classes',
        on_delete: 'RESTRICT',
      },
      {
        table_name: 'pm_tasks',
        column_name: 'package_id',
        target: 'pm_packages',
        on_delete: 'RESTRICT',
      },
      {
        table_name: 'vehicle_pm_schedule',
        column_name: 'package_id',
        target: 'pm_packages',
        on_delete: 'RESTRICT',
      },
      {
        table_name: 'vehicle_pm_schedule',
        column_name: 'vehicle_id',
        target: 'vehicles',
        on_delete: 'RESTRICT',
      },
    ]);
  });
});
