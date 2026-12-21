import {
  formatDocumentNumber,
  NUMBERING_CONFIG,
  NumberingConfigSchema,
  wibCalendarDay,
  type GoodsReceiptSavedResponse,
  type Role,
} from '@bmi/shared';
import type pg from 'pg';
import { drizzle, type NodePgClient } from 'drizzle-orm/node-postgres';
import type { Actor } from '../../../core/iam/actions.js';
import { CorrectionService } from '../../../core/inventory/correction-service.js';
import { NoLowStockAlert } from '../../../core/inventory/low-stock.js';
import { ReceiptService } from '../../../core/inventory/receipt-service.js';
import type { ClockPort } from '../../../ports/clock.js';
import type { ReceiptGateways } from '../../../ports/goods-receipts.js';
import type { UnitOfWork } from '../../../ports/unit-of-work.js';
import { ScryptPasswordHasher } from '../../crypto/scrypt-password-hasher.js';
import { seedCompletedDocument } from '../seed-completed-document.js';
import { receiptGateways } from '../receipt-gateways.js';
import { seedPart, type SeedPart } from '../seed-part.js';
import type { DbTransaction } from '../unit-of-work.js';

/**
 * DEC-113, DEC-130, ADR-0003: dummy data for the local trial, typed by hand (never read from the
 * artboards, ADR-0001). Never used by the app's tests as fixtures, never loaded into staging or
 * production. Each later task adds the dummy data its feature needs here.
 */

export interface TrialAccount {
  role: Role;
  name: string;
  email: string;
  password: string;
}

export class TrialAlreadySeededError extends Error {
  constructor() {
    super('This database already holds the local trial; run pnpm trial:reset to start again.');
    this.name = 'TrialAlreadySeededError';
  }
}

// DEC-172: the cap identity of every account; the trial shows a filled NIP in the SPK document.
const PEOPLE: readonly { role: Role; name: string; nip: string }[] = [
  { role: 'System_Admin', name: 'Yusuf', nip: 'SA001' },
  { role: 'Planner', name: 'Sari', nip: 'PLN001' },
  { role: 'Supervisor', name: 'Budi S.', nip: 'SPV001' },
  { role: 'GM', name: 'Hendra', nip: 'GM001' },
  { role: 'Access_Manager', name: 'Rina', nip: 'AM001' },
  { role: 'Mechanic', name: 'Joko', nip: 'MCH001' },
  { role: 'Warehouse_Manager', name: 'Andi', nip: 'WH001' },
  { role: 'Field_Coordinator', name: 'Agus', nip: 'FC001' },
  { role: 'Driver', name: 'Dedi', nip: 'DRV001' },
  { role: 'Accounting', name: 'Wulan', nip: 'ACC001' },
];

const emailOf = (role: Role) => `${role.toLowerCase().replaceAll('_', '-')}@trial.test`;

const LAYOUT = '{"frontDrawing":"None","spareCount":0,"axles":[{"role":"Steer","tyresPerSide":1}]}';

/** One SPK per status of SM-SPK; steps and spk_approvals rows agree with the status. */
type TrialSpk = {
  status: string;
  title: string;
  category: string;
  priority: string;
  steps: string[];
  /** DEC-166: a completion request waits on this SPK. */
  completionRequested?: boolean;
};

const SPKS: TrialSpk[] = [
  {
    status: 'Draft',
    title: 'Tyre rotation',
    category: 'Tyre',
    priority: 'Normal',
    steps: ['Locked', 'Locked'],
  },
  {
    status: 'Pending_Approval',
    title: 'Brake pads front',
    category: 'Corrective',
    priority: 'Urgent',
    steps: ['Locked', 'Locked'],
  },
  {
    status: 'Rejected',
    title: 'Clutch replacement',
    category: 'Corrective',
    priority: 'High',
    steps: ['Locked', 'Locked'],
  },
  {
    status: 'Active',
    title: 'Oil leak at the gearbox',
    category: 'Corrective',
    priority: 'Normal',
    steps: ['Open', 'Locked'],
  },
  {
    status: 'In_Progress',
    title: 'Brake overhaul',
    category: 'Corrective',
    priority: 'High',
    steps: ['Verified', 'Open'],
  },
  {
    status: 'Pending_Verification',
    title: 'Air dryer replacement',
    category: 'Corrective',
    priority: 'Normal',
    steps: ['Verified', 'Submitted'],
  },
  // TASK-210, DEC-166: the completion cycle — one SPK the Planner may request, one that already
  // waits, so the Approver can decide and the QA can compare CompletionReview.
  {
    status: 'Pending_Verification',
    title: 'Ready to complete',
    category: 'PM',
    priority: 'Normal',
    steps: ['Verified', 'Verified'],
  },
  {
    status: 'Pending_Verification',
    title: 'Waiting completion',
    category: 'PM',
    priority: 'High',
    steps: ['Verified', 'Verified'],
    completionRequested: true,
  },
  {
    status: 'Pending_Amendment',
    title: 'Radiator hose burst',
    category: 'Corrective',
    priority: 'Urgent',
    steps: ['Verified', 'Open'],
  },
  {
    status: 'Completed',
    title: 'PM 20.000 km',
    category: 'PM',
    priority: 'Normal',
    steps: ['Verified', 'Verified'],
  },
  {
    status: 'Cancelled',
    title: 'Wiper blades',
    category: 'Other',
    priority: 'Low',
    steps: ['Locked', 'Locked'],
  },
] as const;

const APPROVED = new Set([
  'Active',
  'In_Progress',
  'Pending_Verification',
  'Pending_Amendment',
  'Completed',
]);

type Db = Pick<pg.ClientBase, 'query'>;

/** TASK-318: the trial's direct step fixtures also write their explicit linear graph edges. */
async function addLinearWorkflowEdges(db: Db, spkId: number): Promise<void> {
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

/** Seeds an empty trial database in one transaction and returns the accounts with their passwords. */
export async function seedTrial(
  db: Db,
  options: { now: Date; password: () => string },
): Promise<TrialAccount[]> {
  const { rows: existing } = await db.query(
    `SELECT 1 FROM users WHERE email LIKE '%@trial.test' LIMIT 1`,
  );
  if (existing.length > 0) throw new TrialAlreadySeededError();

  // Times as UTC text, so the session time zone never shifts them (NFR-14).
  const ago = (hours: number) => new Date(options.now.getTime() - hours * 3_600_000).toISOString();
  const hasher = new ScryptPasswordHasher();

  await db.query('BEGIN');
  // DEC-145, DEC-146: the seed writes SPKs in every status with their steps, so it uses the named
  // exception of the step freeze trigger for its own transaction only (migration 0015).
  await db.query(`SET LOCAL bmi.step_revision = 'on'`);
  try {
    await db.query(
      `INSERT INTO app_settings (setting_key, setting_value) VALUES ('system_mode', '"Live"'::jsonb)
       ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value`,
    );

    const accounts: TrialAccount[] = [];
    const ids = new Map<Role, string>();
    for (const person of PEOPLE) {
      const account = { ...person, email: emailOf(person.role), password: options.password() };
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO users (name, email, password_hash, must_change_password, nip)
         VALUES ($1, $2, $3, false, $4) RETURNING id`,
        [account.name, account.email, await hasher.hash(account.password), account.nip],
      );
      const id = rows[0]?.id ?? '';
      ids.set(person.role, id);
      await db.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, $2)`, [id, person.role]);
      accounts.push(account);
    }
    const idOf = (role: Role) => ids.get(role) ?? null;

    // Vehicles: one powered class and one towed class; documents come with TASK-601 (DEC-122).
    const layout = async (code: string, name: string) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO chassis_layouts (code, name, definition, axle_count, tyre_count)
           VALUES ($1, $2, $3::jsonb, 1, 2) RETURNING id`,
          [code, name, LAYOUT],
        )
      ).rows[0]?.id;
    const headLayout = await layout('Trial_Tractor_4x2', 'Tractor 4x2');
    const trailerLayout = await layout('Trial_Trailer', 'Trailer 3 axles');
    const vehicleClass = async (code: string, name: string, unitKind: string, layoutId?: string) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO vehicle_classes (code, name, unit_kind, default_chassis_layout_id)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [code, name, unitKind, layoutId],
        )
      ).rows[0]?.id;
    const head = await vehicleClass('Trial_Head', 'Tractor head', 'Powered', headLayout);
    const trailer = await vehicleClass('Trial_Tail', 'Trailer tail', 'Towed', trailerLayout);
    const vehicle = async (plate: string, classId?: string, layoutId?: string, km = 0) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO vehicles (license_plate, vehicle_class_id, chassis_layout_id, current_odometer)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [plate, classId, layoutId, km],
        )
      ).rows[0]?.id;
    const fleet = [
      await vehicle('B 9012 KX', head, headLayout, 48210),
      await vehicle('B 1234 ABC', head, headLayout, 120450),
      await vehicle('B 5521 UY', head, headLayout, 87300),
      await vehicle('B 7710 TR', trailer, trailerLayout),
    ];

    // TASK-209, DEC-164: dummy PM packages for the local trial, typed by hand (never the artboard
    // data). The official PM-1 to PM-3 seed of REQ-PM-002 stays with TASK-607.
    const trialPackages = [
      {
        classId: head,
        code: 'TRL-PM1',
        name: 'Trial 10.000 km',
        km: 10000,
        days: 180,
        active: true,
        tasks: ['Engine oil and filter', 'Diesel filter', 'Fluid check'],
      },
      {
        classId: head,
        code: 'TRL-PM2',
        name: 'Trial 20.000 km',
        km: 20000,
        days: 360,
        active: true,
        tasks: ['Engine oil and filter', 'Air filter', 'Tyre rotation', 'Brake pad inspection'],
      },
      {
        classId: trailer,
        code: 'TRL-TOW',
        name: 'Trial trailer 90 d',
        km: null,
        days: 90,
        active: true,
        tasks: ['Brake and light check', 'Tyre pressure check'],
      },
      {
        classId: head,
        code: 'TRL-OLD',
        name: 'Trial old package',
        km: 40000,
        days: 720,
        active: false,
        tasks: ['Transmission and differential oil'],
      },
    ];
    for (const one of trialPackages) {
      const { rows: packaged } = await db.query<{ id: string }>(
        `INSERT INTO pm_packages (vehicle_class_id, package_code, package_name, interval_km, interval_days, is_active)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [one.classId, one.code, one.name, one.km, one.days, one.active],
      );
      for (const [index, description] of one.tasks.entries()) {
        await db.query(
          `INSERT INTO pm_tasks (package_id, task_description, sort_order) VALUES ($1, $2, $3)`,
          [packaged[0]?.id, description, index + 1],
        );
      }
    }

    // TASK-112, DEC-134: dummy vendors of three kinds for the vendor master.
    await db.query(
      `INSERT INTO vendors (code, name, vendor_type, phone, address)
       VALUES ('TRIAL_FILTER', 'PT Sumber Filter (dummy)', 'Supplier', '021-555-0101', 'Jl. Industri 12, Cikarang'),
              ('TRIAL_BENGKEL', 'Bengkel Jaya (dummy)', 'Workshop', '021-555-0122', NULL),
              ('TRIAL_VULKAN', 'Vulkanisir Jaya (dummy)', 'Retread', '021-555-0144', NULL)`,
    );

    // Step modules with their PRD codes (9.6); the registry of TASK-207 wins when it exists.
    // TASK-211 (DEC-169, DEC-170): the kit icon each module shows on the step banner and card.
    await db.query(
      `INSERT INTO assignment_modules (code, name, ui_component, executor_roles, scope_rules, completion_section, cost_kind, sort_order, icon)
       VALUES ('Stock', 'Stock', 'StockStep', '{Warehouse_Manager}', '{}', '{"rows":[]}', 'Parts', 1, 'box'),
              ('Part_Purchase', 'Part Purchase', 'PartPurchaseStep', '{Field_Coordinator}', '{}', '{"rows":[]}', 'Parts', 2, 'cart'),
              ('Mechanic_Action', 'Mechanic Action', 'MechanicActionStep', '{Mechanic}', '{}', '{"rows":[]}', 'Labor', 3, 'wrench'),
              -- DEC-160: the engine's test module, so the composer offers one module with code
              -- until TASK-306; the trial-seed test keeps it equal to the dummy's contract row.
              ('Dummy', 'Dummy step', 'DummyStep', '{Mechanic}', '{}', '{"rows":[{"label":"Dummy check","value":"Checked"}]}', 'None', 4, NULL)
       ON CONFLICT (code) DO NOTHING`,
    );

    const { rows: formats } = await db.query<{ value: unknown }>(
      `SELECT setting_value AS value FROM app_settings WHERE setting_key = 'numbering_formats'`,
    );
    // The stored formats (migration 0009), or the PRD defaults when a database has none.
    const numbering = formats[0] ? NumberingConfigSchema.parse(formats[0].value) : NUMBERING_CONFIG;
    const planner = idOf('Planner');
    const supervisor = idOf('Supervisor');

    for (const [index, spk] of SPKS.entries()) {
      const createdAt = ago(72 - index * 6);
      const { rows: next } = await db.query<{ value: string }>(
        `SELECT nextval('spk_number_seq')::text AS value`,
      );
      const spkNumber = formatDocumentNumber(
        'SPK',
        BigInt(next[0]?.value ?? '0'),
        new Date(createdAt),
        numbering,
      );
      const approved = APPROVED.has(spk.status);
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO spks (spk_number, vehicle_id, title, category, request_source, description, status,
           priority, created_by, created_at, status_before_amendment, approved_by, approved_at,
           cancelled_by, cancel_reason)
         VALUES ($1, $2, $3, $4, 'Manual_Planner', $5, $6, $7, $8,
           $9::timestamptz AT TIME ZONE 'UTC', $10, $11, $12::timestamptz AT TIME ZONE 'UTC', $13, $14)
         RETURNING id`,
        [
          spkNumber,
          fleet[index % fleet.length],
          spk.title,
          spk.category,
          `${spk.title}: dummy data for the local trial.`,
          spk.status,
          spk.priority,
          planner,
          createdAt,
          spk.status === 'Pending_Amendment' ? 'In_Progress' : null,
          approved ? supervisor : null,
          approved ? ago(70 - index * 6) : null,
          spk.status === 'Cancelled' ? planner : null,
          spk.status === 'Cancelled' ? 'Raised twice by mistake.' : null,
        ],
      );
      const spkId = rows[0]?.id;

      for (const [step, status] of spk.steps.entries()) {
        const opened = status !== 'Locked';
        const submitted = status === 'Submitted' || status === 'Verified';
        const verified = status === 'Verified';
        const executor = opened ? idOf(step === 0 ? 'Warehouse_Manager' : 'Mechanic') : null;
        await db.query(
          `INSERT INTO spk_assignments (spk_id, sequence_no, module, executor_roles, verifier_role, status,
             assigned_to, executed_by, opened_at, submitted_at, verified_at, verified_by)
           VALUES ($1, $2, $3, $4::role_t[], 'Planner', $5::asg_status_t, $6, $7,
             $8::timestamptz AT TIME ZONE 'UTC', $9::timestamptz AT TIME ZONE 'UTC',
             $10::timestamptz AT TIME ZONE 'UTC', $11)`,
          [
            spkId,
            step + 1,
            step === 0 ? 'Stock' : 'Mechanic_Action',
            step === 0 ? '{Warehouse_Manager}' : '{Mechanic}',
            status,
            executor,
            // C2: the executor cap exists only after its Submit; the same row stamps the time.
            submitted ? executor : null,
            opened ? ago(60 - index * 6) : null,
            submitted ? ago(50 - index * 6) : null,
            verified ? ago(45 - index * 6) : null,
            verified ? planner : null,
          ],
        );
      }
      await addLinearWorkflowEdges(db, Number(spkId));
      // TASK-204 (DEC-87): every opened step has its Open event, where its waiting time starts.
      await db.query(
        `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at)
         SELECT id, 1, 'Open', opened_at, opened_at FROM spk_assignments
         WHERE spk_id = $1 AND opened_at IS NOT NULL`,
        [spkId],
      );
      // C2: the Start/Submit/Verify events stamp the caps and the execution times; a *_by column
      // without its event would print a fabricated 1970 time.
      await db.query(
        `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at, actor_id)
         SELECT id, 1, 'Start', opened_at + interval '5 minutes', opened_at + interval '5 minutes',
                executed_by FROM spk_assignments WHERE spk_id = $1 AND opened_at IS NOT NULL`,
        [spkId],
      );
      await db.query(
        `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at, actor_id)
         SELECT id, 1, 'Submit', submitted_at, submitted_at, executed_by FROM spk_assignments
         WHERE spk_id = $1 AND submitted_at IS NOT NULL`,
        [spkId],
      );
      await db.query(
        `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at, actor_id)
         SELECT id, 1, 'Verify', verified_at, verified_at, verified_by FROM spk_assignments
         WHERE spk_id = $1 AND verified_at IS NOT NULL`,
        [spkId],
      );

      const approval = async (
        stage: string,
        action: string,
        by: string | null,
        role: Role,
        hours: number,
        note: string | null = null,
      ) =>
        db.query(
          `INSERT INTO spk_approvals (spk_id, stage, action, acted_by, approver_role, acted_at, note)
           VALUES ($1, $2, $3, $4, $5, $6::timestamptz AT TIME ZONE 'UTC', $7)`,
          [spkId, stage, action, by, role, ago(hours), note],
        );
      if (spk.status !== 'Draft' && spk.status !== 'Cancelled') {
        await approval('Creation', 'Submit', planner, 'Planner', 71 - index * 6);
      }
      if (spk.status === 'Rejected') {
        await approval(
          'Creation',
          'Reject',
          supervisor,
          'Supervisor',
          70 - index * 6,
          'Combine with the PM 20.000 km job to save a second workshop day.',
        );
      }
      if (approved) await approval('Creation', 'Approve', supervisor, 'Supervisor', 70 - index * 6);
      if (spk.completionRequested) {
        // DEC-166: the request time and its approval row, as the API writes them.
        await db.query(
          `UPDATE spks SET completion_requested_at = (now() AT TIME ZONE 'UTC') - interval '5 hours'
           WHERE id = $1`,
          [spkId],
        );
        await approval('Completion', 'Request_Completion', planner, 'Planner', 5);
      }
      if (spk.status === 'Completed') {
        await approval('Completion', 'Request_Completion', planner, 'Planner', 40 - index * 6);
        await approval('Completion', 'Approve', idOf('GM'), 'GM', 39 - index * 6);
        // I4: a Completed SPK reads its frozen snapshot; seed the same model/checksum the real
        // completion transaction writes, so the trial never exercises a defensive live path.
        if (spkId) {
          await seedCompletedDocument(
            db as unknown as NodePgClient,
            Number(spkId),
            new Date(ago(39 - index * 6)),
          );
        }
      }
    }

    const warehouse = accounts.find(({ role }) => role === 'Warehouse_Manager');
    const warehouseId = Number(idOf('Warehouse_Manager'));
    await seedTrialParts(db, warehouseId);
    await seedTrialReceipts(db, { id: warehouseId, name: warehouse?.name ?? '' }, options.now);

    await db.query('COMMIT');
    return accounts;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

/** TASK-302: one part for each status and one in L; the first one was used on the SPK in progress. */
async function seedTrialParts(db: Db, userId: number): Promise<void> {
  const { rows: vendor } = await db.query<{ id: string }>(
    `SELECT id FROM vendors WHERE code = 'TRIAL_FILTER'`,
  );
  const { rows: step } = await db.query<{ spkId: string; stepId: string; vehicleId: string }>(
    `SELECT spks.id AS "spkId", step.id AS "stepId", spks.vehicle_id AS "vehicleId"
       FROM spks JOIN spk_assignments step ON step.spk_id = spks.id
      WHERE spks.status = 'In_Progress' AND step.module = 'Stock'`,
  );
  const receipt = (number: string, qty: string, unitPrice: string) => ({
    number,
    vendorId: Number(vendor[0]?.id),
    userId,
    qty,
    unitPrice,
  });
  const client = db as unknown as NodePgClient;
  const parts: SeedPart[] = [
    {
      sku: 'TRL-FLT-01',
      name: 'Fuel filter',
      category: 'Filter',
      unit: 'pcs',
      brand: 'Donaldson',
      reorderPoint: '4',
      rack: 'C-03',
      receipt: receipt('GR-TRIAL-0001', '12', '137500'),
      issue: {
        number: 'GI-TRIAL-0001',
        spkId: Number(step[0]?.spkId),
        stepId: Number(step[0]?.stepId),
        vehicleId: Number(step[0]?.vehicleId),
        qty: '2',
      },
    },
    {
      sku: 'TRL-OIL-90',
      name: 'Gear oil 90',
      category: 'Oil',
      unit: 'L',
      brand: 'Pertamina',
      reorderPoint: '60',
      rack: 'D-01',
      receipt: receipt('GR-TRIAL-0002', '1250.5', '52300'),
    },
    {
      sku: 'TRL-BRK-07',
      name: 'Brake lining rear',
      category: 'Brake',
      unit: 'set',
      brand: null,
      reorderPoint: '3',
      rack: 'B-05',
      receipt: receipt('GR-TRIAL-0003', '2', '815000'),
    },
    {
      sku: 'TRL-CLT-02',
      name: 'Clutch disc 15 inch',
      category: 'Clutch',
      unit: 'pcs',
      brand: 'Exedy',
      reorderPoint: '1',
      rack: null,
    },
    {
      sku: 'TRL-BLB-24',
      name: 'Headlamp bulb 24 V, old type',
      category: 'Lampu',
      unit: 'pcs',
      brand: null,
      reorderPoint: '0',
      rack: null,
      isActive: false,
    },
  ];
  for (const part of parts) await seedPart(client, part);
}

/**
 * TASK-303: a posted receipt of two lines with one correction, then an unfinished draft. The services
 * write them inside the transaction of the seed, so numbers, cards and audit records are real ones.
 */
async function seedTrialReceipts(
  db: Db,
  user: { id: number; name: string },
  now: Date,
): Promise<void> {
  const gateways: ReceiptGateways = {
    ...receiptGateways(drizzle(db as unknown as NodePgClient) as unknown as DbTransaction),
    // TASK-305 (DEC-182): the trial seed writes Live directly and must never raise a Low Stock alert.
    lowStockAlerts: new NoLowStockAlert(),
  };
  const inSeed: UnitOfWork<ReceiptGateways> = { run: (work) => work(gateways) };
  const clock: ClockPort = { now: () => now, wibToday: () => wibCalendarDay(now) };
  const service = new ReceiptService(inSeed, clock, { views: () => Promise.resolve([]) });
  const actor: Actor = {
    user: {
      ...user,
      email: emailOf('Warehouse_Manager'),
      role: 'Warehouse_Manager',
      mustChangePassword: false,
    },
    capabilities: new Set(['inventory.manage']),
    systemMode: 'Live',
  };
  const key = (step: string) => ({ key: `trial-receipt-${step}`, requestHash: step });
  const savedIn = (answer: { body: unknown }) => (answer.body as GoodsReceiptSavedResponse).receipt;

  const { rows: vendor } = await db.query<{ id: string }>(
    `SELECT id FROM vendors WHERE code = 'TRIAL_FILTER'`,
  );
  const line = { expiryDate: null, rack: null };
  const receipt = {
    receivedDate: wibCalendarDay(now),
    vendorId: Number(vendor[0]?.id),
    poNumber: 'PO-TRIAL-0007',
    invoiceNumber: 'INV-TRIAL-0031',
    lines: [
      { ...line, sku: 'TRL-FLT-01', quantity: '4.00', unitPrice: '141000.0000' },
      {
        ...line,
        sku: 'TRL-OIL-90',
        quantity: '209.50',
        unitPrice: '53150.0000',
        expiryDate: '2029-03-31',
      },
    ],
  };
  const { id, version } = savedIn(await service.create(actor, receipt, key('create')));
  const posted = savedIn(await service.post(actor, id, { ...receipt, version }, key('post')));
  const { rows: first } = await db.query<{ id: string }>(
    `SELECT id FROM goods_receipt_items WHERE goods_receipt_id = $1 AND sku = 'TRL-FLT-01'`,
    [id],
  );
  await new CorrectionService(inSeed, clock).correct(
    actor,
    id,
    {
      lineId: Number(first[0]?.id),
      quantity: '3.00',
      unitPrice: '141000.0000',
      reason: 'One filter was dented and went back with the driver.',
      invoiceFileId: null,
      version: posted.version,
    },
    key('correct'),
  );

  await service.create(
    actor,
    {
      receivedDate: wibCalendarDay(now),
      vendorId: null,
      poNumber: 'PO-TRIAL-0009',
      invoiceNumber: null,
      lines: [{ ...line, sku: 'TRL-BRK-07', quantity: '4.00', unitPrice: null }],
    },
    key('draft'),
  );
}
