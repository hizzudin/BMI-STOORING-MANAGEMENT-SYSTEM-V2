import { describe, expect, it } from 'vitest';
import { testPool } from '../harness/database.js';

// TASK-208 (DEC-86, DEC-121, DEC-162 (7)): migration 0019 gives a document type its optional SPK
// preset, kept on the newest version of the preset.

describe('migration 0019 document_types', () => {
  it('DEC-86 migration 0019 adds document_types.preset_id bigint null with an FK to spk_presets', async () => {
    const { rows } = await testPool().query<{ data_type: string; is_nullable: string }>(
      `SELECT data_type, is_nullable FROM information_schema.columns
       WHERE table_name = 'document_types' AND column_name = 'preset_id'`,
    );
    expect(rows).toEqual([{ data_type: 'bigint', is_nullable: 'YES' }]);
    const fk = await testPool().query<{ target: string; on_delete: string }>(
      `SELECT ccu.table_name AS target, rc.delete_rule AS on_delete
       FROM information_schema.key_column_usage kcu
       JOIN information_schema.referential_constraints rc ON rc.constraint_name = kcu.constraint_name
       JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = kcu.constraint_name
       WHERE kcu.table_name = 'document_types' AND kcu.column_name = 'preset_id'`,
    );
    expect(fk.rows).toEqual([{ target: 'spk_presets', on_delete: 'RESTRICT' }]);
  });
});
