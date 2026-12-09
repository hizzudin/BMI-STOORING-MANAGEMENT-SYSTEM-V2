import { describe, expect, it } from 'vitest';
import { insertAccount } from '../iam/auth-harness.js';
import { testPool } from '../harness/database.js';
import { insertVehicle } from '../harness/modules.js';

// TASK-212 (DEC-172, REQ-SPKD-004, REQ-IAM-002, §9.6): migration 0021 adds users.nip with its
// partial unique index and spk_documents with the append-only/PDF-once trigger.

const columns = async (table: string) => {
  const { rows } = await testPool().query<{
    column_name: string;
    data_type: string;
    is_nullable: string;
    column_default: string | null;
    character_maximum_length: number | null;
  }>(
    `SELECT column_name, data_type, is_nullable, column_default, character_maximum_length
     FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`,
    [table],
  );
  return Object.fromEntries(rows.map((row) => [row.column_name, row]));
};

const snapshot = {
  head: {
    number: 'SPK-20261209-0001',
    title: 'Tyre rotation',
    category: 'Tyre',
    priority: 'Normal',
    source: 'Manual_Planner',
    reportReference: null,
    status: 'Completed',
    notFinal: false,
  },
  creator: { name: 'Sari', role: 'Planner', nip: 'PLN01' },
  createdAt: '2026-12-09T01:00:00.000Z',
  vehicle: { licensePlate: 'B 9001 RG', className: 'Tractor head' },
  description: 'Uji dokumen.',
  steps: [
    {
      sequenceNo: 1,
      name: 'Dummy step',
      status: 'Verified',
      tracksWorkTime: true,
      openedAt: null,
      startedAt: null,
      submittedAt: null,
      verifiedAt: null,
      attemptNo: 1,
      returnCount: 0,
      pauses: [],
      rows: [],
      files: [],
      costs: { parts: null, services: null, stooring: null, document: null, total: '0' },
      times: {
        workingSeconds: 0,
        waitingToStartSeconds: 0,
        pausedSeconds: 0,
        waitingVerificationSeconds: 0,
        leadSeconds: null,
        returns: 0,
        longestPhase: null,
      },
      enteredLate: false,
      inProgress: false,
      executor: null,
      verifier: null,
    },
  ],
  costs: { parts: null, services: null, stooring: null, document: null, total: '0' },
  execution: {
    totalWorkingSeconds: 0,
    totalPausedSeconds: 0,
    totalWaitingSeconds: 0,
    leadSeconds: null,
    creationWaitSeconds: null,
    completionWaitSeconds: null,
  },
  placement: { rows: [], drawing: false },
  creationCap: null,
  completionCap: null,
  checksum: null,
  templateVersion: 1,
};

let spkSequence = 0;

/** A minimal Draft SPK, its Steps not needed: only the FK and the unique target matter. */
async function insertSpk(): Promise<number> {
  spkSequence += 1;
  const vehicleId = await insertVehicle();
  const creator = await insertAccount({ role: 'Planner' });
  const { rows } = await testPool().query<{ id: string }>(
    `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description, status, created_by)
     VALUES ($1, $2, 'Document check', 'Corrective', 'Manual_Planner', 'Uji.', 'Draft', $3)
     RETURNING id`,
    [`SPK-DOC-${process.pid}-${spkSequence}`, vehicleId, creator.id],
  );
  return Number(rows[0]?.id);
}

async function insertDocument(spkId: number, checksum = 'a'.repeat(64)): Promise<void> {
  await testPool().query(
    `INSERT INTO spk_documents (spk_id, snapshot, template_version, checksum, frozen_at)
     VALUES ($1, $2::jsonb, 1, $3, '2026-12-09T02:00:00Z')`,
    [spkId, JSON.stringify(snapshot), checksum],
  );
}

describe('DEC-172 migration 0021 users.nip', () => {
  it('DEC-172 adds users.nip VARCHAR(20), nullable for legacy rows', async () => {
    const byName = await columns('users');
    expect(byName.nip).toMatchObject({
      data_type: 'character varying',
      is_nullable: 'YES',
      character_maximum_length: 20,
    });
  });

  it('DEC-172 makes the NIP unique only among live accounts', async () => {
    const { rows } = await testPool().query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE tablename = 'users' AND indexname = 'uq_users_nip'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.indexdef).toContain('UNIQUE INDEX');
    expect(rows[0]?.indexdef).toContain('(nip)');
    expect(rows[0]?.indexdef).toContain('deleted_at IS NULL');
    const one = await insertAccount({ role: 'Mechanic' });
    await testPool().query(`UPDATE users SET nip = 'MECH01' WHERE id = $1`, [one.id]);
    const other = await insertAccount({ role: 'Mechanic' });
    await expect(
      testPool().query(`UPDATE users SET nip = 'MECH01' WHERE id = $1`, [other.id]),
    ).rejects.toThrow(/uq_users_nip|duplicate key/);
    await testPool().query(`UPDATE users SET deleted_at = now() WHERE id = $1`, [other.id]);
    await testPool().query(`UPDATE users SET nip = 'MECH01' WHERE id = $1`, [other.id]);
  });
});

describe('DEC-172 migration 0021 spk_documents', () => {
  it('DEC-172 creates the snapshot, template version, checksum and frozen time', async () => {
    const byName = await columns('spk_documents');
    expect(byName.id).toMatchObject({ data_type: 'bigint', is_nullable: 'NO' });
    expect(byName.spk_id).toMatchObject({ data_type: 'bigint', is_nullable: 'NO' });
    expect(byName.snapshot).toMatchObject({ data_type: 'jsonb', is_nullable: 'NO' });
    expect(byName.template_version).toMatchObject({ data_type: 'integer', is_nullable: 'NO' });
    expect(byName.checksum).toMatchObject({ is_nullable: 'NO' });
    expect(byName.frozen_at).toMatchObject({ is_nullable: 'NO' });
    // M1: §9.6 and the design note say VARCHAR(300), not 200.
    expect(byName.pdf_key).toMatchObject({
      is_nullable: 'YES',
      character_maximum_length: 300,
    });
    expect(byName.pdf_sha256).toMatchObject({ is_nullable: 'YES' });
    expect(byName.pdf_written_at).toMatchObject({ is_nullable: 'YES' });
  });

  it('DEC-172 one row per SPK, ON DELETE RESTRICT to spks', async () => {
    const { rows: unique } = await testPool().query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE tablename = 'spk_documents' AND indexdef LIKE '%UNIQUE%'`,
    );
    expect(unique.some((row) => row.indexdef.includes('spk_id'))).toBe(true);
    const { rows } = await testPool().query<{ target: string; on_delete: string }>(
      `SELECT ccu.table_name AS target, rc.delete_rule AS on_delete
       FROM information_schema.key_column_usage kcu
       JOIN information_schema.referential_constraints rc ON rc.constraint_name = kcu.constraint_name
       JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = kcu.constraint_name
       WHERE kcu.table_name = 'spk_documents' AND kcu.column_name = 'spk_id'`,
    );
    expect(rows).toEqual([{ target: 'spks', on_delete: 'RESTRICT' }]);
  });

  it('DEC-172 refuses an UPDATE of the frozen fields and every DELETE', async () => {
    const spkId = await insertSpk();
    const otherSpkId = await insertSpk();
    await insertDocument(spkId);
    const changes: Record<string, string> = {
      snapshot: `'{"head": {}}'::jsonb`,
      template_version: '2',
      checksum: `'${'b'.repeat(64)}'`,
      frozen_at: `'2026-12-10T00:00:00Z'`,
      spk_id: String(otherSpkId),
    };
    for (const [column, value] of Object.entries(changes)) {
      await expect(
        testPool().query(`UPDATE spk_documents SET ${column} = ${value} WHERE spk_id = $1`, [
          spkId,
        ]),
      ).rejects.toThrow(/append-only/);
    }
    await expect(
      testPool().query(`DELETE FROM spk_documents WHERE spk_id = $1`, [spkId]),
    ).rejects.toThrow(/append-only/);
  });

  it('DEC-172 sets the three PDF columns together once and moves updated_at', async () => {
    const spkId = await insertSpk();
    await insertDocument(spkId);
    const one = { key: 'spk/1/v1.pdf', sha: 'c'.repeat(64), at: '2026-12-09T03:00:00Z' };
    await testPool().query(
      `UPDATE spk_documents SET pdf_key = $2, pdf_sha256 = $3, pdf_written_at = $4, updated_at = now()
       WHERE spk_id = $1`,
      [spkId, one.key, one.sha, one.at],
    );
    const { rows } = await testPool().query<{
      pdf_key: string;
      pdf_sha256: string;
      updated_at: Date;
    }>(`SELECT pdf_key, pdf_sha256, updated_at FROM spk_documents WHERE spk_id = $1`, [spkId]);
    expect(rows[0]).toMatchObject({ pdf_key: one.key, pdf_sha256: one.sha });
    expect(rows[0]?.updated_at).not.toBeNull();
    await expect(
      testPool().query(
        `UPDATE spk_documents SET pdf_key = 'spk/1/v2.pdf', pdf_sha256 = $2, pdf_written_at = now()
         WHERE spk_id = $1`,
        [spkId, 'd'.repeat(64)],
      ),
    ).rejects.toThrow(/set once/);
    // The CHECK refuses a partial set on a row whose PDF is still null (the trigger only guards a
    // second set).
    const freshSpk = await insertSpk();
    await insertDocument(freshSpk);
    await expect(
      testPool().query(`UPDATE spk_documents SET pdf_key = 'only-the-key' WHERE spk_id = $1`, [
        freshSpk,
      ]),
    ).rejects.toThrow(/spk_documents_check|check constraint/);
  });
});
