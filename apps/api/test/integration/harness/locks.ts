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

/** Resolves once the connection waits for a lock of another one, so no test guesses with a delay. */
export async function untilBlocked(pid: number): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const { rows } = await testPool().query<{ blocked: boolean }>(
      'SELECT cardinality(pg_blocking_pids($1)) > 0 AS blocked',
      [pid],
    );
    if (rows[0]?.blocked) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Connection ${pid} does not wait for a lock.`);
}
