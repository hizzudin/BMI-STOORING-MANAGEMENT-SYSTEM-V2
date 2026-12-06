import { describe, expect, it } from 'vitest';
import { testPool } from '../harness/database.js';

// TASK-207 (DEC-159): migration 0018 gives assignment_modules the palette icon, a web kit icon
// name; NULL shows the generic icon.

describe('migration 0018 assignment_modules', () => {
  it('DEC-159 migration 0018 adds assignment_modules.icon varchar(40) null', async () => {
    const { rows } = await testPool().query<{
      data_type: string;
      character_maximum_length: number;
      is_nullable: string;
      column_default: string | null;
    }>(
      `SELECT data_type, character_maximum_length, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_name = 'assignment_modules' AND column_name = 'icon'`,
    );
    expect(rows).toEqual([
      {
        data_type: 'character varying',
        character_maximum_length: 40,
        is_nullable: 'YES',
        column_default: null,
      },
    ]);
  });
});
