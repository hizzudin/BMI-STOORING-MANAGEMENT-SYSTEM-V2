import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { testPool } from './database.js';

/** The migrations that write the default `role_permissions` rows, in order (2.2, DEC-115, DEC-117). */
const SEED_MIGRATIONS = ['0004_role_permissions_seed.sql', '0005_role_permissions_locks.sql'];
/** DEC-152: migration 0017 also adds step.correct_time; only its permissions part is run here. */
const STEP_TIME_MIGRATION = '0017_step_time.sql';

/** The worker setup empties every table, so a test that needs the matrix runs its migrations again. */
export async function seedRolePermissions(): Promise<void> {
  for (const name of SEED_MIGRATIONS) {
    const sql = await readFile(join(import.meta.dirname, '../../../migrations', name), 'utf8');
    await testPool().query(sql);
  }
  const stepTime = await readFile(
    join(import.meta.dirname, '../../../migrations', STEP_TIME_MIGRATION),
    'utf8',
  );
  await testPool().query(
    stepTime.slice(
      stepTime.indexOf('-- permissions:start'),
      stepTime.indexOf('-- permissions:end'),
    ),
  );
}
