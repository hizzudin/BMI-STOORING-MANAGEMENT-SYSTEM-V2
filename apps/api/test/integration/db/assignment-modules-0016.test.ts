import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { testPool } from '../harness/database.js';

// TASK-215 (DEC-150, DEC-151): migration 0016 gives assignment_modules the optimistic lock, a
// name unique regardless of case, and numbers the rows 1 to n so no two share a palette place.

const MIGRATION = fileURLToPath(
  new URL('../../../migrations/0016_assignment_modules_name_version.sql', import.meta.url),
);

/** The renumbering statement of the migration, between its two marker comments. */
function renumberStatement(): string {
  const text = readFileSync(MIGRATION, 'utf8');
  const start = text.indexOf('-- renumber:start');
  const end = text.indexOf('-- renumber:end');
  if (start < 0 || end < 0) throw new Error('renumber markers missing in migration 0016');
  return text.slice(start, end);
}

const insert = (code: string, name: string) =>
  testPool().query(
    `INSERT INTO assignment_modules (code, name, ui_component, executor_roles, scope_rules, completion_section, cost_kind)
     VALUES ($1, $2, 'X', '{Mechanic}', '{}', '{"rows":[]}', 'None')`,
    [code, name],
  );

describe('migration 0016 assignment_modules', () => {
  it('REQ-REG-008 0016 adds version 1 to every row', async () => {
    await insert('M0016_V', 'Version check');
    const { rows } = await testPool().query<{ version: number }>(
      `SELECT version FROM assignment_modules WHERE code = 'M0016_V'`,
    );
    expect(rows[0]?.version).toBe(1);
  });

  it('REQ-REG-008 0016 a module name is unique regardless of case', async () => {
    await insert('M0016_A', 'Gudang check');
    await expect(insert('M0016_B', 'GUDANG CHECK')).rejects.toMatchObject({
      code: '23505',
      constraint: 'uq_assignment_modules_name',
    });
  });

  it('REQ-REG-008 0016 renumbers the rows 1 to n by sort_order, name, id', async () => {
    const client = await testPool().connect();
    try {
      await client.query('BEGIN');
      // Only the three rows of this test, in one rolled-back transaction.
      await client.query(
        `DELETE FROM assignment_modules m
         WHERE NOT EXISTS (SELECT 1 FROM spk_assignments a WHERE a.module = m.code)`,
      );
      for (const [code, name] of [
        ['M0016_C', 'C module'],
        ['M0016_A2', 'A module'],
        ['M0016_B2', 'B module'],
      ]) {
        await client.query(
          `INSERT INTO assignment_modules (code, name, ui_component, executor_roles, scope_rules, completion_section, cost_kind)
           VALUES ($1, $2, 'X', '{Mechanic}', '{}', '{"rows":[]}', 'None')`,
          [code, name],
        );
      }
      await client.query(renumberStatement());
      const { rows } = await client.query<{ name: string; sort_order: number }>(
        `SELECT name, sort_order FROM assignment_modules
         WHERE code IN ('M0016_C', 'M0016_A2', 'M0016_B2') ORDER BY sort_order`,
      );
      expect(rows).toEqual([
        { name: 'A module', sort_order: 1 },
        { name: 'B module', sort_order: 2 },
        { name: 'C module', sort_order: 3 },
      ]);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
