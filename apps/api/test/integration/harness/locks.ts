import { drizzle } from 'drizzle-orm/node-postgres';
import type { PoolClient } from 'pg';
import type { DbTransaction } from '../../../src/infra/db/unit-of-work.js';
import { testPool } from './database.js';

// TASK-302 (specs/design.md 5.39): lock tests with real transactions on connections of their own.

export interface OpenTransaction {
  client: PoolClient;
  tx: DbTransaction;
  pid: number;
  end(how: 'COMMIT' | 'ROLLBACK'): Promise<void>;
}

/** A transaction that stays open until the test ends it. */
export async function openTransaction(): Promise<OpenTransaction> {
  const client = await testPool().connect();
  await client.query('BEGIN');
  const { rows } = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
  return {
    client,
    tx: drizzle(client) as unknown as DbTransaction,
    pid: rows[0]?.pid ?? 0,
    end: async (how) => {
      await client.query(how);
      client.release();
    },
  };
}

async function until(sql: string, value: number, failure: string): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const { rows } = await testPool().query<{ met: boolean }>(sql, [value]);
    if (rows[0]?.met) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(failure);
}

/** Resolves once the connection waits for a lock of another one, so no test guesses with a delay. */
export const untilBlocked = (pid: number): Promise<void> =>
  until(
    'SELECT cardinality(pg_blocking_pids($1)) > 0 AS met',
    pid,
    `Connection ${pid} does not wait for a lock.`,
  );

/** Resolves once that many other connections, such as those of the API, wait for a lock of this one. */
export const untilBlocking = (pid: number, waiting = 1): Promise<void> =>
  until(
    `SELECT count(*) >= ${waiting} AS met FROM pg_stat_activity
     WHERE $1::int = ANY (pg_blocking_pids(pid))`,
    pid,
    `Fewer than ${waiting} connections wait for a lock of ${pid}.`,
  );

/** Resolves once that many connections of this test database wait for a lock. */
export const untilWaiting = (waiting: number): Promise<void> =>
  until(
    `SELECT count(*) >= $1::int AS met FROM pg_stat_activity
     WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`,
    waiting,
    `Fewer than ${waiting} connections wait for a lock.`,
  );
