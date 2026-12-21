import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { formatDocumentNumber, NumberingConfigSchema } from '@bmi/shared';
import pg from 'pg';
import { ScryptPasswordHasher } from '../crypto/scrypt-password-hasher.js';
import { runMigrations } from './migrate.js';
import { seedCompletedDocument } from './seed-completed-document.js';
import { seedPart } from './seed-part.js';

/**
 * E2E only: a fresh `bmi_e2e` database with the accounts the browser tests sign in with. The web app's
 * Playwright setup runs it as a command, so the web never imports a database driver (DEC-66). Never
 * used for the local trial or for staging (ADR-0003).
 */
interface Account {
  name: string;
  /** DEC-172: the cap identity the SPK document prints; every e2e account gets one. */
  nip: string;
  email: string;
  password: string;
  role: string;
  mustChangePassword: boolean;
}

const E2E_DATABASE = 'bmi_e2e';
/** A 1 × 1 JPEG, enough for the browser to draw the thumbnail and the viewer (TASK-205). */
const PHOTO = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
);
const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) throw new Error('TEST_DATABASE_URL is required');
const accounts = JSON.parse(process.env.E2E_ACCOUNTS ?? '[]') as Account[];

/** TASK-318: seed fixtures written step-by-step also write their explicit linear graph edges. */
async function addLinearWorkflowEdges(db: pg.Client, spkId: number): Promise<void> {
  await db.query(
    `WITH chain AS (
       SELECT spk_id, id, opened_at,
              LAG(id) OVER (PARTITION BY spk_id ORDER BY sequence_no) AS previous_id
       FROM spk_assignments WHERE spk_id = $1
     )
     INSERT INTO spk_workflow_edges
       (spk_id, from_kind, from_id, to_kind, to_id, branch_key, condition, is_default, active, condition_result)
     SELECT spk_id, 'Step', previous_id, 'Step', id, NULL, NULL, false,
            CASE WHEN opened_at IS NOT NULL THEN true ELSE NULL END, NULL
     FROM chain WHERE previous_id IS NOT NULL`,
    [spkId],
  );
}

// Drop and create through the postgres database, so TEST_DATABASE_URL may name any database.
const adminUrl = new URL(testUrl);
adminUrl.pathname = '/postgres';
const admin = new pg.Client({ connectionString: adminUrl.toString() });
await admin.connect();
try {
  await admin.query(`DROP DATABASE IF EXISTS ${E2E_DATABASE} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${E2E_DATABASE}`);
} finally {
  await admin.end();
}

const url = new URL(testUrl);
url.pathname = `/${E2E_DATABASE}`;
const client = new pg.Client({ connectionString: url.toString() });
await client.connect();
try {
  await runMigrations(client, join(import.meta.dirname, '../../../migrations'));
  // The browser tests run a live system; a fresh database would start in Setup mode (REQ-IAM-010).
  await client.query(
    `INSERT INTO app_settings (setting_key, setting_value) VALUES ('system_mode', '"Live"'::jsonb)`,
  );
  const hasher = new ScryptPasswordHasher();
  for (const account of accounts) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO users (name, nip, email, password_hash, must_change_password) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [
        account.name,
        account.nip,
        account.email,
        await hasher.hash(account.password),
        account.mustChangePassword,
      ],
    );
    await client.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, $2)`, [
      rows[0]?.id,
      account.role,
    ]);
  }
  await seedApprovalFixtures(client);
  await seedStockedPart(client);
  // TASK-305 (DEC-181, DEC-182): both seeds write Live, so the ledger's alert must stay a no-op in them.
  const { rows: notices } = await client.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM notifications',
  );
  if (notices[0]?.count) throw new Error('The E2E seed wrote a notification.');
  console.log(`E2E database ready with ${accounts.length} accounts`);
} finally {
  await client.end();
}

/** The parts of the Inventory journeys; FLW-WHM-04 needs one with 3 pcs in stock (AC-INV-005). */
async function seedStockedPart(db: pg.Client): Promise<void> {
  const { rows: keeper } = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE email = 'sari@e2e.test'`,
  );
  if (!keeper[0]) return;
  await db.query('BEGIN');
  const { rows: vendor } = await db.query<{ id: string }>(
    `INSERT INTO vendors (code, name, vendor_type) VALUES ('E2E_FILTER', 'E2E Filter', 'Supplier') RETURNING id`,
  );
  await seedPart(db, {
    sku: 'E2E-STK-01',
    name: 'Oil filter E2E',
    category: 'Filter',
    unit: 'pcs',
    brand: 'Sakura',
    reorderPoint: '5',
    rack: 'A-12',
    receipt: {
      number: 'GR-E2E-0001',
      vendorId: Number(vendor[0]?.id),
      userId: Number(keeper[0].id),
      qty: '3',
      unitPrice: '85000',
    },
  });
  // FLW-WHM-03 (TASK-303): a supplier and a part without stock, received by that journey alone.
  await db.query(
    `INSERT INTO vendors (code, name, vendor_type) VALUES ('E2E_SUPPLIER', 'E2E Supplier', 'Supplier')`,
  );
  await seedPart(db, {
    sku: 'E2E-GR-01',
    name: 'Air filter E2E',
    category: 'Filter',
    unit: 'pcs',
    brand: null,
    reorderPoint: '2',
    rack: 'A-14',
  });
  await db.query('COMMIT');
}

/**
 * DEC-126: until the step composer (TASK-207) no screen adds steps, so the approval journeys
 * (FLW-APR-01, FLW-APR-06 of TASK-122) start from SPKs the Planner submitted, with their steps,
 * written here. One vehicle; each SPK waits for creation approval.
 */
async function seedApprovalFixtures(db: pg.Client): Promise<void> {
  const { rows: planner } = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE email = 'planner@e2e.test'`,
  );
  const plannerId = planner[0]?.id;
  if (!plannerId) return;
  await db.query(
    `INSERT INTO assignment_modules (code, name, ui_component, executor_roles, scope_rules, completion_section, cost_kind, sort_order, icon)
     VALUES ('Etest_Stock', 'Stock', 'StockStep', '{Warehouse_Manager}', '{}', '{"rows":[]}', 'None', 1, 'box'),
            ('Etest_Mechanic', 'Mechanic Action', 'MechanicStep', '{Mechanic}', '{}', '{"rows":[]}', 'None', 2, 'wrench'),
            -- TASK-215: rows for the Settings Modules journey; the dummy is the one module with code (DEC-148)
            ('Etest_Codeless', 'Wheel alignment', 'WheelStep', '{Mechanic}', '{}', '{"rows":[]}', 'Labor', 3, NULL),
            ('Dummy', 'Dummy step', 'DummyStep', '{Mechanic}', '{}', '{"rows":[]}', 'None', 4, NULL)`,
  );
  const { rows: layout } = await db.query<{ id: string }>(
    `INSERT INTO chassis_layouts (code, name, definition, axle_count, tyre_count)
     VALUES ('E2e_Apr', 'E2E approvals', '{"frontDrawing":"None","spareCount":0,"axles":[{"role":"Steer","tyresPerSide":1}]}', 1, 2)
     RETURNING id`,
  );
  const { rows: klass } = await db.query<{ id: string }>(
    `INSERT INTO vehicle_classes (code, name, default_chassis_layout_id) VALUES ('E2e_Apr', 'E2E head', $1) RETURNING id`,
    [layout[0]?.id],
  );
  // TASK-209 (DEC-164): a Towed class for the days-only rule and the class filter of PM packages.
  const { rows: towLayout } = await db.query<{ id: string }>(
    `INSERT INTO chassis_layouts (code, name, definition, axle_count, tyre_count)
     VALUES ('E2e_Tow_L', 'E2E tow', '{"frontDrawing":"None","spareCount":0,"axles":[{"role":"Steer","tyresPerSide":1}]}', 1, 2)
     RETURNING id`,
  );
  await db.query(
    `INSERT INTO vehicle_classes (code, name, unit_kind, default_chassis_layout_id)
     VALUES ('E2e_Tow', 'E2E tow', 'Towed', $1)`,
    [towLayout[0]?.id],
  );
  const { rows: vehicle } = await db.query<{ id: string }>(
    `INSERT INTO vehicles (license_plate, vehicle_class_id, chassis_layout_id, current_odometer)
     VALUES ('B 1234 APR', $1, $2, 48210) RETURNING id`,
    [klass[0]?.id, layout[0]?.id],
  );
  // NFR-15, DEC-104: numbered as the API numbers them, SPK-yymmddNNNN from spk_number_seq.
  const { rows: formats } = await db.query<{ value: unknown }>(
    `SELECT setting_value AS value FROM app_settings WHERE setting_key = 'numbering_formats'`,
  );
  const numbering = NumberingConfigSchema.parse(formats[0]?.value);
  const createdAt = new Date(Date.now() - 50 * 60_000);
  // The journeys find each SPK by its title, never by a made-up number.
  // FLW-PLN-03 (TASK-123): two more, already rejected by the Supervisor with a reason (T4).
  const { rows: supervisor } = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE email = 'budi@e2e.test'`,
  );
  // FLW-SA-06 (TASK-110): one more submitted by the System Admin, which approves it itself (BR-03).
  const { rows: admin } = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE email = 'yusuf@e2e.test'`,
  );
  const fixtures = [
    { title: 'Approve me', priority: 'Urgent', rejected: false },
    { title: 'Reject me', priority: 'High', rejected: false },
    { title: 'Look back at me', priority: 'Normal', rejected: false },
    { title: 'Resubmit me', priority: 'Normal', rejected: true },
    { title: 'Cancel me', priority: 'Low', rejected: true },
    { title: 'Self approval check', priority: 'Normal', rejected: false, byAdmin: true },
    // FLW-APR-05 (TASK-124): a waiting SPK that a Supervisor cancels with a reason (T15).
    { title: 'Approver cancel me', priority: 'Normal', rejected: false },
    // TASK-212: the SPK document's CancelSPK link spec gets its own SPK, so FLW-APR-05's T15
    // cancelling 'Approver cancel me' does not take the button away from it.
    { title: 'Document cancel me', priority: 'Normal', rejected: false },
    // TASK-212: the SPK document's SPKRejected link spec gets its own rejected SPK, so FLW-PLN-03's
    // T5 resubmitting 'Resubmit me' does not take the Rejected row away from it.
    { title: 'Document rejected me', priority: 'Normal', rejected: true },
  ];
  for (const fixture of fixtures) {
    const creator = fixture.byAdmin && admin[0]?.id ? admin[0].id : plannerId;
    const creatorRole = fixture.byAdmin && admin[0]?.id ? 'System_Admin' : 'Planner';
    const { rows: next } = await db.query<{ value: string }>(
      `SELECT nextval('spk_number_seq')::text AS value`,
    );
    const spkNumber = formatDocumentNumber(
      'SPK',
      BigInt(next[0]?.value ?? '0'),
      createdAt,
      numbering,
    );
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description, status,
         priority, created_by, created_at)
       VALUES ($1, $2, $3, 'Corrective', 'Manual_Planner', 'Brake pedal feels soft.', $7, $4, $5,
         $6::timestamptz AT TIME ZONE 'UTC')
       RETURNING id`,
      [
        spkNumber,
        vehicle[0]?.id,
        fixture.title,
        fixture.priority,
        creator,
        createdAt.toISOString(),
        'Draft',
      ],
    );
    const spkId = rows[0]?.id;
    await db.query(
      `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role, status)
       VALUES ($1, 1, 'Etest_Stock', '{Warehouse_Manager}', 'Planner', 'Locked'),
              ($1, 2, 'Etest_Mechanic', '{Mechanic}', 'Planner', 'Locked')`,
      [spkId],
    );
    await addLinearWorkflowEdges(db, Number(spkId));
    // DEC-145: the steps are written while Draft, then the SPK takes its status.
    await db.query(`UPDATE spks SET status = $2 WHERE id = $1`, [
      spkId,
      fixture.rejected ? 'Rejected' : 'Pending_Approval',
    ]);
    // UTC wall time whatever the session time zone (NFR-14): the columns hold UTC.
    await db.query(
      `INSERT INTO spk_approvals (spk_id, stage, action, acted_by, approver_role, acted_at)
       VALUES ($1, 'Creation', 'Submit', $2, $3, (now() AT TIME ZONE 'UTC') - interval '42 minutes')`,
      [spkId, creator, creatorRole],
    );
    if (fixture.rejected && supervisor[0]?.id) {
      await db.query(
        `INSERT INTO spk_approvals (spk_id, stage, action, acted_by, approver_role, acted_at, note)
         VALUES ($1, 'Creation', 'Reject', $2, 'Supervisor', (now() AT TIME ZONE 'UTC') - interval '20 minutes',
           'Wrong vehicle: use the trailer head')`,
        [spkId, supervisor[0].id],
      );
    }
  }
  // FLW-MEC-07 (TASK-204, DEC-152): an Active SPK whose one Dummy step opened an hour ago,
  // unassigned, for the Mechanic to start earlier, pause, resume and submit.
  const { rows: next } = await db.query<{ value: string }>(
    `SELECT nextval('spk_number_seq')::text AS value`,
  );
  const { rows: journey } = await db.query<{ id: string }>(
    `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description, status,
       priority, created_by, created_at)
     VALUES ($1, $2, 'Step time journey', 'Corrective', 'Manual_Planner', 'Brake pedal feels soft.',
       'Draft', 'Normal', $3, $4::timestamptz AT TIME ZONE 'UTC')
     RETURNING id`,
    [
      formatDocumentNumber('SPK', BigInt(next[0]?.value ?? '0'), createdAt, numbering),
      vehicle[0]?.id,
      plannerId,
      createdAt.toISOString(),
    ],
  );
  const { rows: journeyStep } = await db.query<{ id: string }>(
    `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role, status, opened_at)
     VALUES ($1, 1, 'Dummy', '{Mechanic}', 'Planner', 'Open', (now() AT TIME ZONE 'UTC') - interval '1 hour')
     RETURNING id`,
    [journey[0]?.id],
  );
  await db.query(
    `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at)
     SELECT id, 1, 'Open', opened_at, opened_at FROM spk_assignments WHERE id = $1`,
    [journeyStep[0]?.id],
  );
  await db.query(`UPDATE spks SET status = 'Active' WHERE id = $1`, [journey[0]?.id]);

  // FLW-PLN-09 (TASK-206, DEC-156): an Active SPK whose one Dummy step is Open and unassigned, for
  // Agus to claim, the Planner to reassign to Dedi and Dedi to release.
  const { rows: assignNumber } = await db.query<{ value: string }>(
    `SELECT nextval('spk_number_seq')::text AS value`,
  );
  const { rows: assignSpk } = await db.query<{ id: string }>(
    `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description, status,
       priority, created_by, created_at)
     VALUES ($1, $2, 'Assign me', 'Corrective', 'Manual_Planner', 'Clutch slips under load.',
       'Draft', 'Normal', $3, $4::timestamptz AT TIME ZONE 'UTC')
     RETURNING id`,
    [
      formatDocumentNumber('SPK', BigInt(assignNumber[0]?.value ?? '0'), createdAt, numbering),
      vehicle[0]?.id,
      plannerId,
      createdAt.toISOString(),
    ],
  );
  const { rows: assignStep } = await db.query<{ id: string }>(
    `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role, status, opened_at)
     VALUES ($1, 1, 'Dummy', '{Mechanic}', 'Planner', 'Open', (now() AT TIME ZONE 'UTC') - interval '1 hour')
     RETURNING id`,
    [assignSpk[0]?.id],
  );
  await db.query(
    `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at)
     SELECT id, 1, 'Open', opened_at, opened_at FROM spk_assignments WHERE id = $1`,
    [assignStep[0]?.id],
  );
  await db.query(`UPDATE spks SET status = 'Active' WHERE id = $1`, [assignSpk[0]?.id]);

  // FLW-PLN-05 and FLW-MEC-04 (TASK-205): two In_Progress SPKs whose dummy step 1 the Mechanic
  // submitted with one Ready repair photo attached, and step 2 opened at that submit (T11).
  const { rows: mechanic } = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE email = 'agus@e2e.test'`,
  );
  const mechanicId = mechanic[0]?.id;
  if (!mechanicId) return;
  for (const title of ['Verify me', 'Return me']) {
    const { rows: number } = await db.query<{ value: string }>(
      `SELECT nextval('spk_number_seq')::text AS value`,
    );
    const { rows: spk } = await db.query<{ id: string }>(
      `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description, status,
         priority, created_by, created_at)
       VALUES ($1, $2, $3, 'Corrective', 'Manual_Planner', 'Brake pads worn.', 'Draft', 'Normal', $4,
         $5::timestamptz AT TIME ZONE 'UTC')
       RETURNING id`,
      [
        formatDocumentNumber('SPK', BigInt(number[0]?.value ?? '0'), createdAt, numbering),
        vehicle[0]?.id,
        title,
        plannerId,
        createdAt.toISOString(),
      ],
    );
    const spkId = spk[0]?.id;
    const { rows: steps } = await db.query<{ id: string; sequence_no: number }>(
      `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role, status,
         assigned_to, executed_by, opened_at, started_at, submitted_at)
       VALUES ($1, 1, 'Dummy', '{Mechanic}', 'Planner', 'Submitted', $2, $2,
                (now() AT TIME ZONE 'UTC') - interval '2 hours',
                (now() AT TIME ZONE 'UTC') - interval '90 minutes',
                (now() AT TIME ZONE 'UTC') - interval '30 minutes'),
              ($1, 2, 'Dummy', '{Mechanic}', 'Planner', 'Open', NULL, NULL,
                (now() AT TIME ZONE 'UTC') - interval '30 minutes', NULL, NULL)
       RETURNING id, sequence_no`,
      [spkId, mechanicId],
    );
    const first = steps.find((step) => step.sequence_no === 1)?.id;
    const second = steps.find((step) => step.sequence_no === 2)?.id;
    await addLinearWorkflowEdges(db, Number(spkId));
    await db.query(
      `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at, actor_id)
       SELECT id, 1, 'Open', opened_at, opened_at, NULL::bigint FROM spk_assignments WHERE id = $1
       UNION ALL SELECT id, 1, 'Start', started_at, started_at, $3::bigint FROM spk_assignments WHERE id = $1
       UNION ALL SELECT id, 1, 'Submit', submitted_at, submitted_at, $3::bigint FROM spk_assignments WHERE id = $1
       UNION ALL SELECT id, 1, 'Open', opened_at, opened_at, NULL::bigint FROM spk_assignments WHERE id = $2`,
      [first, second, mechanicId],
    );
    // The photo lies in the API's file storage (STORAGE_FS_ROOT, set by playwright.config.ts).
    const key = `e2e/${title.toLowerCase().replace(/\s+/g, '-')}-pads.jpg`;
    const thumb = key.replace(/\.jpg$/, '-thumb.jpg');
    const root = resolve(process.env.STORAGE_FS_ROOT ?? '.data/storage');
    for (const file of [key, thumb]) {
      await mkdir(dirname(join(root, file)), { recursive: true });
      await writeFile(join(root, file), PHOTO);
    }
    await db.query(
      `INSERT INTO stored_files (storage_key, thumb_key, profile, mime_type, original_name, original_bytes,
         stored_bytes, width, height, sha256, status, uploaded_by, attached_at)
       VALUES ($1, $2, 'Photo', 'image/jpeg', 'pads.jpg', $3, $3, 1, 1, repeat('0', 64), 'Ready', $4,
         now() AT TIME ZONE 'UTC')`,
      [key, thumb, PHOTO.length, mechanicId],
    );
    await db.query(
      `INSERT INTO spk_attachments (spk_id, assignment_id, attachment_type, file_url, file_name, mime_type,
         size_bytes, uploaded_by)
       VALUES ($1, $2, 'Repair_Photo', $3, 'pads.jpg', 'image/jpeg', $4, $5)`,
      [spkId, first, key, PHOTO.length, mechanicId],
    );
    await db.query(`UPDATE spks SET status = 'In_Progress' WHERE id = $1`, [spkId]);
  }

  // FLW-PLN-07 and FLW-APR-03 (TASK-210, DEC-166, DEC-167): Pending_Verification SPKs for the
  // completion cycle: "Complete me" (every step Verified, the Planner may request), "Waiting
  // completion" (a request already waits), and "Partly verified" (a Submitted step, so the request
  // shows its disabled reason).
  const supervisorId = supervisor[0]?.id;
  if (supervisorId) {
    const fixtures: readonly [string, boolean, readonly string[]][] = [
      ['Complete me', false, ['Verified', 'Verified']],
      ['Waiting completion', true, ['Verified', 'Verified']],
      ['Reject completion', true, ['Verified', 'Verified']],
      ['Partly verified', false, ['Verified', 'Submitted']],
      // TASK-212: the SPK document's CompletionReview link spec gets its own requestable SPK, so
      // FLW-PLN-07 requesting completion on 'Complete me' does not take the button away from it.
      ['Document completion me', false, ['Verified', 'Verified']],
    ];
    for (const [title, requested, stepStatuses] of fixtures) {
      const { rows: number } = await db.query<{ value: string }>(
        `SELECT nextval('spk_number_seq')::text AS value`,
      );
      const { rows: spk } = await db.query<{ id: string }>(
        `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description,
           status, priority, created_by, created_at)
         VALUES ($1, $2, $3, 'PM', 'Manual_Planner', 'PM 20.000 km service.', 'Draft', 'Normal', $4,
           $5::timestamptz AT TIME ZONE 'UTC')
         RETURNING id`,
        [
          formatDocumentNumber('SPK', BigInt(number[0]?.value ?? '0'), createdAt, numbering),
          vehicle[0]?.id,
          title,
          plannerId,
          createdAt.toISOString(),
        ],
      );
      const spkId = spk[0]?.id;
      for (const [index, stepStatus] of stepStatuses.entries()) {
        const done = stepStatus === 'Verified';
        await db.query(
          `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role,
             status, opened_at, submitted_at, executed_by, verified_by, verified_at)
           VALUES ($1, $2, 'Dummy', '{Mechanic}', 'Planner', $3,
             (now() AT TIME ZONE 'UTC') - interval '3 hours',
             (now() AT TIME ZONE 'UTC') - interval '2 hours', $4, $5,
             CASE WHEN $6 THEN (now() AT TIME ZONE 'UTC') - interval '1 hour' ELSE NULL END)`,
          [spkId, index + 1, stepStatus, mechanicId, done ? supervisorId : null, done],
        );
      }
      await addLinearWorkflowEdges(db, Number(spkId));
      await db.query(
        `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at, actor_id)
         SELECT id, 1, 'Open', opened_at, opened_at, NULL::bigint FROM spk_assignments
         WHERE spk_id = $1`,
        [spkId],
      );
      await db.query(`UPDATE spks SET status = 'Pending_Verification' WHERE id = $1`, [spkId]);
      if (requested) {
        await db.query(
          `INSERT INTO spk_approvals (spk_id, stage, action, acted_by, approver_role, acted_at)
           VALUES ($1, 'Completion', 'Request_Completion', $2, 'Planner',
             (now() AT TIME ZONE 'UTC') - interval '5 minutes')`,
          [spkId, plannerId],
        );
        await db.query(
          `UPDATE spks SET completion_requested_at = (now() AT TIME ZONE 'UTC') - interval '5 minutes'
           WHERE id = $1`,
          [spkId],
        );
      }
    }

    // TASK-212 (DEC-171, DEC-172): "Completed checksum" — a Completed SPK whose one-page document
    // prints the final checksum. The e2e rows carry no snapshot; the read service's defensive live
    // path (the known note) computes the checksum, so the screen still shows the final artifact.
    {
      const { rows: number } = await db.query<{ value: string }>(
        `SELECT nextval('spk_number_seq')::text AS value`,
      );
      const { rows: spk } = await db.query<{ id: string }>(
        `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description,
           status, priority, created_by, created_at, completion_requested_at)
         VALUES ($1, $2, 'Completed checksum', 'PM', 'Manual_Planner', 'PM 20.000 km service.',
           'Draft', 'Normal', $3, $4::timestamptz AT TIME ZONE 'UTC',
           (now() AT TIME ZONE 'UTC') - interval '2 hours')
         RETURNING id`,
        [
          formatDocumentNumber('SPK', BigInt(number[0]?.value ?? '0'), createdAt, numbering),
          vehicle[0]?.id,
          plannerId,
          createdAt.toISOString(),
        ],
      );
      const spkId = spk[0]?.id;
      for (const index of [0, 1]) {
        await db.query(
          `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role,
             status, opened_at, submitted_at, executed_by, verified_by, verified_at)
           VALUES ($1, $2, 'Dummy', '{Mechanic}', 'Planner', 'Verified',
             (now() AT TIME ZONE 'UTC') - interval '5 hours',
             (now() AT TIME ZONE 'UTC') - interval '4 hours', $3, $4,
             (now() AT TIME ZONE 'UTC') - interval '3 hours')`,
          [spkId, index + 1, mechanicId, supervisorId],
        );
      }
      await addLinearWorkflowEdges(db, Number(spkId));
      await db.query(
        `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at, actor_id)
         SELECT id, 1, 'Open', opened_at, opened_at, NULL::bigint FROM spk_assignments
         WHERE spk_id = $1`,
        [spkId],
      );
      // C2: the cap times come from their events; a *_by column without its event would print a
      // fabricated 1970 time in QA/E2E.
      await db.query(
        `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at, actor_id)
         SELECT id, 1, 'Start', opened_at + interval '5 minutes', opened_at + interval '5 minutes',
                executed_by FROM spk_assignments WHERE spk_id = $1`,
        [spkId],
      );
      await db.query(
        `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at, actor_id)
         SELECT id, 1, 'Submit', submitted_at, submitted_at, executed_by
         FROM spk_assignments WHERE spk_id = $1 AND submitted_at IS NOT NULL`,
        [spkId],
      );
      await db.query(
        `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at, actor_id)
         SELECT id, 1, 'Verify', verified_at, verified_at, verified_by
         FROM spk_assignments WHERE spk_id = $1 AND verified_at IS NOT NULL`,
        [spkId],
      );
      await db.query(
        `INSERT INTO spk_approvals (spk_id, stage, action, acted_by, approver_role, acted_at)
         VALUES ($1, 'Creation', 'Submit', $2, 'Planner',
             (now() AT TIME ZONE 'UTC') - interval '6 hours'),
           ($1, 'Creation', 'Approve', $3, 'Supervisor',
             (now() AT TIME ZONE 'UTC') - interval '5 hours'),
           ($1, 'Completion', 'Request_Completion', $2, 'Planner',
             (now() AT TIME ZONE 'UTC') - interval '2 hours'),
           ($1, 'Completion', 'Approve', $3, 'Supervisor',
             (now() AT TIME ZONE 'UTC') - interval '1 hour')`,
        [spkId, plannerId, supervisorId],
      );
      // DEC-145: the steps are written while Draft, then the SPK takes its final status.
      await db.query(`UPDATE spks SET status = 'Completed' WHERE id = $1`, [spkId]);
      // I4: the Completed document is the frozen artifact, not a defensive live read.
      if (spkId) {
        await seedCompletedDocument(db, Number(spkId), new Date(Date.now() - 3_600_000));
      }
    }
  }
}
