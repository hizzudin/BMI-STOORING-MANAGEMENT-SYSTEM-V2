import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  NUMBERING_CONFIG,
  ROLES,
  SPK_STATUSES,
  parseStoredDocument,
  type GoodsReceiptListResponse,
  type GoodsReceiptResponse,
  type PartDetailResponse,
  type PartListResponse,
  type SpkResponse,
} from '@bmi/shared';
import { documentChecksum } from '../../../src/core/spk/spk-document-checksum.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { PG_POOL, PLANNER_APPROVAL_END } from '../../../src/app.tokens.js';
import {
  seedTrial,
  TrialAlreadySeededError,
  type TrialAccount,
} from '../../../src/infra/db/trial/trial-seed.js';
import {
  TRIAL_TARGET_MESSAGE,
  trialDatabaseUrl,
} from '../../../src/infra/db/trial/trial-target.js';
import { dummyModule } from '../../../src/modules/dummy/dummy-module.js';
import type { PlannerApprovalEndScheduler } from '../../../src/ports/planner-approval.js';
import { testPool } from '../harness/database.js';
import { seedRolePermissions } from '../harness/role-permissions.js';
import { postJson } from '../iam/auth-harness.js';

// TASK-131: the local trial seed (DEC-113, DEC-130, ADR-0003). It runs here against the test
// database only; the trial itself uses bmi_trial, which tests never touch.

class NoScheduler implements PlannerApprovalEndScheduler {
  scheduleEnd(): Promise<void> {
    return Promise.resolve();
  }
}

let app: INestApplication;
let baseUrl: string;
let accounts: TrialAccount[] = [];

const account = (role: string) => {
  const found = accounts.find((item) => item.role === role);
  if (!found) throw new Error(`no trial ${role}`);
  return found;
};

async function signIn(role: string): Promise<{ status: number; token: string }> {
  const { email, password } = account(role);
  const response = await postJson(baseUrl, '/auth/sign-in', { email, password, client: 'mobile' });
  const body = (await response.json()) as { accessToken?: string };
  return { status: response.status, token: body.accessToken ?? '' };
}

beforeAll(async () => {
  // The harness empties role_permissions; a migrated trial database holds the default matrix.
  await seedRolePermissions();
  // It also empties the numbering formats of migration 0009, which the receipts of the seed read.
  await testPool().query(
    `INSERT INTO app_settings (setting_key, setting_value) VALUES ('numbering_formats', $1::jsonb)`,
    [JSON.stringify(NUMBERING_CONFIG)],
  );
  const client = await testPool().connect();
  try {
    accounts = await seedTrial(client, {
      now: new Date('2026-11-16T01:00:00Z'),
      password: () => `Trial${Math.random().toString(36).slice(2, 10)}7`,
    });
  } finally {
    client.release();
  }
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PG_POOL)
    .useValue(testPool())
    .overrideProvider(PLANNER_APPROVAL_END)
    .useValue(new NoScheduler())
    .compile();
  app = moduleRef.createNestApplication();
  await app.listen(0);
  baseUrl = await app.getUrl();
});

afterAll(async () => {
  await app.close();
});

describe('DEC-130 the trial runs only on a local bmi_trial database', () => {
  it('DEC-130 localhost and 127.0.0.1 with bmi_trial are accepted; the default is local', () => {
    expect(trialDatabaseUrl({})).toBe('postgres://bmi:bmi_local_dev@localhost:5432/bmi_trial');
    expect(
      trialDatabaseUrl({ TRIAL_DATABASE_URL: 'postgres://u:p@127.0.0.1:5433/bmi_trial' }),
    ).toBe('postgres://u:p@127.0.0.1:5433/bmi_trial');
  });

  it('ADR-0003 another host, bmi_dev or any other database is refused', () => {
    for (const url of [
      'postgres://u:p@db.example.com:5432/bmi_trial',
      'postgres://u:p@10.0.0.5:5432/bmi_trial',
      'postgres://u:p@localhost:5432/bmi_dev',
      'postgres://u:p@localhost:5432/postgres',
    ]) {
      expect(() => trialDatabaseUrl({ TRIAL_DATABASE_URL: url })).toThrow(TRIAL_TARGET_MESSAGE);
    }
  });
});

describe('DEC-113 DEC-130 the trial seed', () => {
  it('DEC-113 one account per role, each signs in with the password the seed made', async () => {
    expect(accounts.map((item) => item.role).sort()).toEqual([...ROLES].sort());
    for (const item of accounts) {
      expect(item.email).toMatch(/@trial\.test$/);
      expect((await signIn(item.role)).status).toBe(200);
    }
    const { rows } = await testPool().query<{ role: string }>(
      `SELECT r.role FROM users u JOIN user_roles r ON r.user_id = u.id WHERE u.email = $1`,
      [account('Supervisor').email],
    );
    expect(rows).toEqual([{ role: 'Supervisor' }]);
  });

  it('DEC-130 DEC-166 one SPK per status plus the completion fixtures, numbered SPK-yymmddNNNN, with steps and approval rows that agree', async () => {
    const { rows } = await testPool().query<{
      status: string;
      title: string;
      spk_number: string;
      steps: string[];
      actions: string[] | null;
      cancel_reason: string | null;
      status_before_amendment: string | null;
    }>(
      `SELECT s.status, s.title, s.spk_number, s.cancel_reason, s.status_before_amendment,
         (SELECT array_agg(a.status::text ORDER BY a.sequence_no) FROM spk_assignments a WHERE a.spk_id = s.id) AS steps,
         (SELECT array_agg(p.action::text ORDER BY p.acted_at, p.id) FROM spk_approvals p WHERE p.spk_id = s.id) AS actions
       FROM spks s JOIN users u ON u.id = s.created_by
       WHERE u.email = $1`,
      [account('Planner').email],
    );
    const byStatus = new Map(rows.map((row) => [row.status, row]));
    expect([...byStatus.keys()].sort()).toEqual([...SPK_STATUSES].sort());
    for (const row of rows) expect(row.spk_number).toMatch(/^SPK-\d{10}$/);

    const steps = (status: string) => byStatus.get(status)?.steps;
    const actions = (status: string) => byStatus.get(status)?.actions ?? [];
    expect(steps('Draft')).toEqual(['Locked', 'Locked']);
    expect(actions('Draft')).toEqual([]);
    expect(actions('Pending_Approval')).toEqual(['Submit']);
    expect(actions('Rejected')).toEqual(['Submit', 'Reject']);
    expect(steps('Active')).toEqual(['Open', 'Locked']);
    expect(actions('Active')).toEqual(['Submit', 'Approve']);
    expect(steps('In_Progress')).toEqual(['Verified', 'Open']);
    // DEC-166: the two completion fixtures; every step Verified, one request already waits.
    const completion = (title: string) => rows.find((row) => row.title === title);
    expect(completion('Ready to complete')?.steps).toEqual(['Verified', 'Verified']);
    expect(completion('Ready to complete')?.actions).toEqual(['Submit', 'Approve']);
    expect(completion('Waiting completion')?.steps).toEqual(['Verified', 'Verified']);
    expect(completion('Waiting completion')?.actions).toEqual([
      'Submit',
      'Approve',
      'Request_Completion',
    ]);
    expect(byStatus.get('Pending_Amendment')?.status_before_amendment).toBe('In_Progress');
    expect(steps('Completed')).toEqual(['Verified', 'Verified']);
    expect(actions('Completed')).toEqual(['Submit', 'Approve', 'Request_Completion', 'Approve']);
    expect(byStatus.get('Cancelled')?.cancel_reason).toBeTruthy();
  });

  it('DEC-172 C2 I4 the Completed trial SPK has its frozen document and every cap time', async () => {
    const { rows } = await testPool().query<{
      snapshot: unknown;
      checksum: string;
      template_version: number;
    }>(
      `SELECT d.snapshot, d.checksum, d.template_version FROM spk_documents d
       JOIN spks s ON s.id = d.spk_id WHERE s.status = 'Completed'`,
    );
    expect(rows).toHaveLength(1);
    const stored = rows[0];
    if (!stored) throw new Error('the seed wrote no frozen document');
    // DEC-174 [B1]: a new completion freezes template version 2; the stored version picks the parser.
    expect(stored.template_version).toBe(2);
    const snapshot = parseStoredDocument(stored.snapshot, stored.template_version);
    expect(snapshot.completionCap?.at).not.toBeNull();
    for (const step of snapshot.steps) {
      expect(step.executor?.at).not.toBeNull();
      expect(step.verifier?.at).not.toBeNull();
    }
    expect(JSON.stringify(snapshot)).not.toContain('1970-01-01');
    expect(documentChecksum(snapshot)).toBe(stored.checksum.trim());
  });

  it('REQ-INV-009 the trial seed leaves no notification, with TRL-BRK-07 and TRL-CLT-02 below their reorder points', async () => {
    const { rows: parts } = await testPool().query<{
      sku: string;
      qty: string;
      reorder: string;
      is_active: boolean;
    }>(
      `SELECT sku, stock_qty AS qty, reorder_point AS reorder, is_active
       FROM parts_catalog WHERE sku IN ('TRL-BRK-07', 'TRL-CLT-02') ORDER BY sku`,
    );
    expect(parts).toEqual([
      { sku: 'TRL-BRK-07', qty: '2.00', reorder: '3.00', is_active: true },
      { sku: 'TRL-CLT-02', qty: '0.00', reorder: '1.00', is_active: true },
    ]);
    const { rows } = await testPool().query<{ count: number }>(
      'SELECT count(*)::int AS count FROM notifications',
    );
    expect(rows[0]?.count).toBe(0);
  });

  it('DEC-130 Verify: the Planner submits the seeded draft, a Supervisor approves it', async () => {
    const planner = await signIn('Planner');
    const { rows } = await testPool().query<{ id: string }>(
      `SELECT s.id FROM spks s JOIN users u ON u.id = s.created_by
       WHERE u.email = $1 AND s.status = 'Draft'`,
      [account('Planner').email],
    );
    const spkId = Number(rows[0]?.id);
    const auth = (token: string) => ({ authorization: `Bearer ${token}` });
    const one = await fetch(`${baseUrl}/spks/${spkId}`, { headers: auth(planner.token) });
    const body = (await one.json()) as SpkResponse & { message?: string };
    expect(`${one.status} ${body.message ?? ''}`).toBe('200 ');
    const { spk } = body;
    const submitted = await fetch(`${baseUrl}/spks/${spkId}/submit`, {
      method: 'POST',
      headers: {
        ...auth(planner.token),
        'Content-Type': 'application/json',
        'Idempotency-Key': `trial-submit-${spkId}`,
      },
      // TASK-207: Submit sends the fields and steps on screen with the version.
      body: JSON.stringify({
        vehicleId: spk.vehicle.id,
        title: spk.title,
        category: spk.category,
        priority: spk.priority,
        requiresDowntime: spk.requiresDowntime,
        description: spk.description,
        steps: spk.steps.map(({ sequenceNo: _no, ...step }) => step),
        version: spk.version,
      }),
    });
    expect(submitted.status).toBe(200);
    const supervisor = await signIn('Supervisor');
    const approved = await fetch(`${baseUrl}/approvals/spk/${spkId}/approve`, {
      method: 'POST',
      headers: {
        ...auth(supervisor.token),
        'Content-Type': 'application/json',
        'Idempotency-Key': `trial-${spkId}`,
      },
      body: JSON.stringify({ version: ((await submitted.json()) as SpkResponse).spk.version }),
    });
    expect(approved.status).toBe(200);
  });

  it('REQ-INV-001 the Warehouse Manager sees five parts: one for each status, one in L, one used on an SPK', async () => {
    const { token } = await signIn('Warehouse_Manager');
    const read = async <T>(path: string): Promise<T> => {
      const answer = await fetch(`${baseUrl}${path}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(answer.status).toBe(200);
      return (await answer.json()) as T;
    };
    const { parts } = await read<PartListResponse>('/parts');
    expect(parts.map((part) => part.status).sort()).toEqual([
      'Inactive',
      'Low',
      'OK',
      'OK',
      'Out of stock',
    ]);
    expect(parts.filter((part) => part.unit === 'L')).toHaveLength(1);
    const details = await Promise.all(
      parts.map((part) => read<PartDetailResponse>(`/parts/${part.id}`)),
    );
    expect(details.flatMap((detail) => detail.usedOn.rows)).toHaveLength(1);
  });

  it('REQ-INV-004 REQ-INV-005 the Warehouse Manager finds a draft and a posted receipt of two lines with a correction', async () => {
    const { token } = await signIn('Warehouse_Manager');
    const read = async <T>(path: string): Promise<T> => {
      const answer = await fetch(`${baseUrl}${path}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(answer.status).toBe(200);
      return (await answer.json()) as T;
    };
    const { receipts } = await read<GoodsReceiptListResponse>('/goods-receipts');
    const [draft, posted] = receipts;
    expect(draft).toMatchObject({ status: 'Draft', vendorName: null, lineCount: 1, total: '0.00' });
    expect(posted).toMatchObject({ status: 'Posted', lineCount: 2 });
    for (const one of [draft, posted]) expect(one?.number).toMatch(/^GR-\d{10}$/);
    const { receipt } = await read<GoodsReceiptResponse>(`/goods-receipts/${posted?.id}`);
    expect(receipt.corrections).toHaveLength(1);
    expect(receipt.corrections[0]).toMatchObject({ quantityBefore: '4.00', quantityAfter: '3.00' });
    expect(receipt.allowedActions).toEqual(['correct']);
  });

  it('DEC-160 the trial holds the dummy row', async () => {
    const { row } = dummyModule;
    const { rows } = await testPool().query(
      `SELECT name, ui_component, config_schema, creation_schema, executor_roles::text,
         scope_rules, completion_section, cost_kind, tracks_work_time, is_active, icon
       FROM assignment_modules WHERE code = $1`,
      [row.code],
    );
    expect(rows).toEqual([
      {
        name: row.name,
        ui_component: row.uiComponent,
        config_schema: row.configSchema,
        creation_schema: row.creationSchema,
        executor_roles: `{${row.executorRoles.join(',')}}`,
        scope_rules: row.scopeRules,
        completion_section: row.completionSection,
        cost_kind: row.costKind,
        tracks_work_time: row.tracksWorkTime,
        is_active: row.isActive,
        icon: row.icon,
      },
    ]);
  });

  it('DEC-130 a database that already holds the trial is not seeded twice', async () => {
    const client = await testPool().connect();
    try {
      await expect(
        seedTrial(client, { now: new Date(), password: () => 'Trial2nd7' }),
      ).rejects.toBeInstanceOf(TrialAlreadySeededError);
    } finally {
      client.release();
    }
  });
});
