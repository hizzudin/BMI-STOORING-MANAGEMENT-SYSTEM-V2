import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type pg from 'pg';
import { testPool } from './database.js';

const MIGRATIONS_DIR = join(import.meta.dirname, '../../../migrations');

export const runMigrationFile = async (client: pg.PoolClient, name: string): Promise<void> => {
  await client.query(await readFile(join(MIGRATIONS_DIR, name), 'utf8'));
};

/**
 * Runs `work` on a schema migrated up to, and without, the file that starts with `before`. A schema
 * in one transaction that is rolled back, not a database: CREATE and DROP DATABASE wait for a
 * checkpoint, which takes minutes on a slow disk. The runner itself is tested under TX-01.
 */
export async function inSchemaBefore(
  before: string,
  work: (client: pg.PoolClient, schema: string) => Promise<void>,
): Promise<void> {
  const schema = `before_${before}`;
  const names = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
  const client = await testPool().connect();
  try {
    await client.query(`BEGIN; CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema}`);
    for (const name of names.filter((name) => name < before)) await runMigrationFile(client, name);
    await work(client, schema);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

const insertedId = async (client: pg.PoolClient, sql: string, params: unknown[] = []) =>
  Number((await client.query(`${sql} RETURNING id`, params)).rows[0]?.id);

export const insertOldUser = (client: pg.PoolClient): Promise<number> =>
  insertedId(
    client,
    `INSERT INTO users (name, email, password_hash) VALUES ('Planner', 'planner@bmi.test', 'x')`,
  );

/** An SPK with one part line, written as the schema of that time had it. */
export async function insertOldPartLine(
  client: pg.PoolClient,
  sku: string,
  qty = 0,
): Promise<void> {
  const user = await insertOldUser(client);
  const layout = await insertedId(
    client,
    `INSERT INTO chassis_layouts (code, name, definition, axle_count, tyre_count) VALUES ('L', 'L', '{}', 1, 2)`,
  );
  const klass = await insertedId(
    client,
    `INSERT INTO vehicle_classes (code, name, default_chassis_layout_id) VALUES ('C', 'C', $1)`,
    [layout],
  );
  const vehicle = await insertedId(
    client,
    `INSERT INTO vehicles (license_plate, vehicle_class_id, chassis_layout_id) VALUES ('B 1 X', $1, $2)`,
    [klass, layout],
  );
  const spk = await insertedId(
    client,
    `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description, created_by)
     VALUES ('SPK-1', $1, 'Old', 'PM', 'Manual_Planner', '', $2)`,
    [vehicle, user],
  );
  await insertedId(
    client,
    `INSERT INTO spk_parts (spk_id, sku, part_name, qty) VALUES ($1, $2, 'Old line', $3)`,
    [spk, sku, qty],
  );
}
