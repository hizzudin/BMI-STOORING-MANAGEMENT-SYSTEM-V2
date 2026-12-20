import type {
  DocumentCap,
  DocumentStep,
  DocumentStepV2,
  DocumentStepV3,
  DocumentWorkflowDecision,
  SpkDocument,
  SpkDocumentV2,
  SpkDocumentV3,
} from '../schemas/documents.js';

/**
 * Typed dummy data (ADR-0001, DEC-172 [N11]): never re-typed from the artboard at runtime; the tests
 * own it. The identities (number, plate, people) are deliberately different from the artboard's
 * sample values and the one normal document carries no placement snapshot (TASK-508/509).
 */
const NUMBER = 'SPK-2612080001';

const cap = (
  action: DocumentCap['action'],
  context: string,
  name: string,
  nip: string,
  role: DocumentCap['role'],
  at: string | null,
  self: Partial<DocumentCap> = {},
): DocumentCap => ({
  action,
  context: `${context} · ${NUMBER}`,
  name,
  nip,
  role,
  at,
  ...self,
});

const step = (
  sequenceNo: number,
  name: string,
  status: DocumentStep['status'],
  costs: DocumentStep['costs'],
  times: DocumentStep['times'],
  executor: DocumentCap | null,
  verifier: DocumentCap | null,
  rows: DocumentStep['rows'],
  files: DocumentStep['files'] = [],
  timestamps: {
    openedAt?: string | null;
    startedAt?: string | null;
    submittedAt?: string | null;
    verifiedAt?: string | null;
  } = {},
): DocumentStep => ({
  sequenceNo,
  name,
  status,
  tracksWorkTime: true,
  openedAt: timestamps.openedAt ?? '2026-10-30T08:30:00+07:00',
  startedAt: timestamps.startedAt ?? '2026-10-30T08:37:29+07:00',
  submittedAt: timestamps.submittedAt ?? '2026-10-30T08:38:40+07:00',
  verifiedAt: timestamps.verifiedAt ?? '2026-10-30T09:10:00+07:00',
  attemptNo: 1,
  returnCount: 0,
  pauses: [],
  rows,
  files,
  costs,
  times,
  enteredLate: false,
  inProgress: false,
  executor,
  verifier,
});

const empty = { parts: null, services: null, stooring: null, document: null, total: '0' };

export const normalDocumentFixture: SpkDocument = {
  head: {
    number: NUMBER,
    title: 'PM 10.000 km · brake check',
    category: 'PM',
    priority: 'Normal',
    source: 'Manual_Planner',
    reportReference: 'RB-2612070002',
    status: 'Completed',
    notFinal: false,
  },
  creator: { name: 'Nadia P.', role: 'Planner', nip: 'PLN20001' },
  createdAt: '2026-10-30T07:45:00+07:00',
  vehicle: { licensePlate: 'B 3140 TQ', className: 'Tractor head' },
  description:
    'PM 10.000 km; brake check; clutch noise on the incline. Transport to the Cikarang stooring area for the brake work.',
  steps: [
    step(
      1,
      'Stock',
      'Verified',
      { parts: '958000', services: null, stooring: null, document: null, total: '958000' },
      {
        workingSeconds: 1409,
        waitingToStartSeconds: 449,
        pausedSeconds: 0,
        waitingVerificationSeconds: 1800,
        leadSeconds: 2400,
        returns: 0,
        longestPhase: 'waitingVerification',
      },
      cap(
        'EXECUTED',
        'Step 1',
        'Tegar',
        'WH20001',
        'Warehouse_Manager',
        '2026-10-30T08:38:40+07:00',
      ),
      cap('VERIFIED', 'Step 1', 'Nadia P.', 'PLN20001', 'Planner', '2026-10-30T09:10:00+07:00'),
      [
        { label: 'Parts', value: 'Oil filter × 1, engine oil 15W-40 18 L' },
        { label: 'Stock', value: 'Rp 958.000' },
      ],
      [
        {
          name: 'stock-before.jpg',
          type: 'Repair_Photo',
          uploadedBy: 'Tegar',
          at: '2026-10-30T08:12:10+07:00',
        },
      ],
    ),
    step(
      2,
      'Part Purchase',
      'Verified',
      { parts: '145000', services: null, stooring: null, document: null, total: '145000' },
      {
        workingSeconds: 600,
        waitingToStartSeconds: 261,
        pausedSeconds: 0,
        waitingVerificationSeconds: 1300,
        leadSeconds: 3600,
        returns: 1,
        longestPhase: 'waitingVerification',
      },
      cap(
        'EXECUTED',
        'Step 2',
        'Lestari',
        'FC20001',
        'Field_Coordinator',
        '2026-10-30T09:00:00+07:00',
      ),
      cap('VERIFIED', 'Step 2', 'Nadia P.', 'PLN20001', 'Planner', '2026-10-30T09:10:00+07:00'),
      [{ label: 'Parts', value: 'Brake hose × 1 — Rp 145.000 (Field purchase)' }],
      [
        {
          name: 'receipt.jpg',
          type: 'Receipt',
          uploadedBy: 'Lestari',
          at: '2026-10-30T08:55:00+07:00',
        },
      ],
      { submittedAt: '2026-10-30T09:00:00+07:00' },
    ),
    step(
      3,
      'Transport',
      'Verified',
      { parts: null, services: null, stooring: '250000', document: null, total: '250000' },
      {
        workingSeconds: 0,
        waitingToStartSeconds: 449,
        pausedSeconds: 0,
        waitingVerificationSeconds: 900,
        leadSeconds: 5700,
        returns: 0,
        longestPhase: 'waitingVerification',
      },
      cap('EXECUTED', 'Step 3', 'Fajar', 'MCH20001', 'Mechanic', '2026-10-30T10:00:00+07:00'),
      cap('VERIFIED', 'Step 3', 'Nadia P.', 'PLN20001', 'Planner', '2026-10-30T10:05:00+07:00'),
      [{ label: 'Stooring', value: 'Cikarang — Rp 250.000 (location trail not printed)' }],
      [
        {
          name: 'arrival.jpg',
          type: 'Repair_Photo',
          uploadedBy: 'Fajar',
          at: '2026-10-30T09:55:00+07:00',
        },
      ],
      { submittedAt: '2026-10-30T10:00:00+07:00', verifiedAt: '2026-10-30T10:05:00+07:00' },
    ),
    step(
      4,
      'Mechanic Action',
      'Verified',
      { parts: null, services: '770000', stooring: null, document: null, total: '770000' },
      {
        workingSeconds: 10974,
        waitingToStartSeconds: 0,
        pausedSeconds: 2400,
        waitingVerificationSeconds: 89700,
        leadSeconds: 85865,
        returns: 0,
        longestPhase: 'waitingVerification',
      },
      cap('EXECUTED', 'Step 4', 'Fajar', 'MCH20001', 'Mechanic', '2026-10-30T14:10:05+07:00'),
      cap('VERIFIED', 'Step 4', 'Nadia P.', 'PLN20001', 'Planner', '2026-10-31T08:21:05+07:00', {
        selfVerified: true,
      }),
      [{ label: 'Service', value: 'PM 10.000 km, brake check — Rp 770.000' }],
      [
        {
          name: 'service-invoice.pdf',
          type: 'Invoice',
          uploadedBy: 'Fajar',
          at: '2026-10-30T14:10:00+07:00',
        },
      ],
      {
        submittedAt: '2026-10-30T14:10:05+07:00',
        verifiedAt: '2026-10-31T08:21:05+07:00',
      },
    ),
    step(
      5,
      'Part Replacement',
      'Verified',
      { parts: null, services: null, stooring: null, document: null, total: '0' },
      {
        workingSeconds: 1200,
        waitingToStartSeconds: 0,
        pausedSeconds: 0,
        waitingVerificationSeconds: 300,
        leadSeconds: 88200,
        returns: 0,
        longestPhase: 'working',
      },
      cap('EXECUTED', 'Step 5', 'Fajar', 'MCH20001', 'Mechanic', '2026-10-31T08:45:00+07:00'),
      cap('VERIFIED', 'Step 5', 'Nadia P.', 'PLN20001', 'Planner', '2026-10-31T09:00:00+07:00'),
      [{ label: 'Placement', value: 'P6 replaced T 1042 with T 1099 (old Worn Out)' }],
      [
        {
          name: 'placement.jpg',
          type: 'Repair_Photo',
          uploadedBy: 'Fajar',
          at: '2026-10-31T08:42:00+07:00',
        },
      ],
      { submittedAt: '2026-10-31T08:45:00+07:00', verifiedAt: '2026-10-31T09:00:00+07:00' },
    ),
  ],
  costs: {
    parts: '1103000',
    services: '770000',
    stooring: '250000',
    document: null,
    total: '2123000',
  },
  execution: {
    totalWorkingSeconds: 14183,
    totalPausedSeconds: 2400,
    totalWaitingSeconds: 95159,
    // The first Open (2026-10-30 08:30) to the last Verify (2026-10-31 09:00), 24 h 30 min.
    leadSeconds: 88200,
    creationWaitSeconds: 1620,
    completionWaitSeconds: 5400,
  },
  placement: { rows: [], drawing: false },
  creationCap: cap(
    'APPROVED',
    'Creation',
    'Hendra W.',
    'SPV20001',
    'Supervisor',
    '2026-10-30T08:12:00+07:00',
  ),
  completionCap: cap(
    'APPROVED',
    'Completion',
    'Hendra W.',
    'SPV20001',
    'Supervisor',
    '2026-10-31T10:00:00+07:00',
  ),
  checksum: 'A1B2C3D4' + '0'.repeat(56),
  templateVersion: 1,
};

// One entered start and one open phase exercise the DEC-172 marks without changing the normal layout.
const thirdStep = normalDocumentFixture.steps[2];
if (thirdStep) thirdStep.enteredLate = true;

/** The maximal fixture of DEC-172 [B9]: 8 steps, a 500-character description and 30 cost rows. */
export const maximalDocumentFixture: SpkDocument = (() => {
  const maximalNumber = 'SPK-2612089999';
  const steps: DocumentStep[] = Array.from({ length: 8 }, (_, index) => {
    const sequenceNo = index + 1;
    return step(
      sequenceNo,
      `Step ${sequenceNo} long module name`,
      sequenceNo <= 5 ? 'Verified' : 'Open',
      sequenceNo === 1
        ? {
            parts: String(100000 + index),
            services: null,
            stooring: null,
            document: null,
            total: String(100000 + index),
          }
        : empty,
      {
        workingSeconds: 3600 + index,
        waitingToStartSeconds: 60,
        pausedSeconds: 30,
        waitingVerificationSeconds: 120,
        leadSeconds: 4000,
        returns: 0,
        longestPhase: 'working',
      },
      sequenceNo <= 5
        ? cap(
            'EXECUTED',
            `Step ${sequenceNo}`,
            `Executor number ${sequenceNo}`,
            '10050',
            'Mechanic',
            '2026-10-30T08:00:00+07:00',
          )
        : null,
      sequenceNo <= 5
        ? cap(
            'VERIFIED',
            `Step ${sequenceNo}`,
            `Verifier number ${sequenceNo}`,
            '10051',
            'Planner',
            '2026-10-30T09:00:00+07:00',
          )
        : null,
      Array.from({ length: 4 }, (_, row) => ({
        label: `Cost row ${row + 1}`,
        value: `A long value for step ${sequenceNo} row ${row + 1}`,
      })),
    );
  });
  for (const step of steps) {
    for (const one of [step.executor, step.verifier]) {
      if (one) one.context = one.context.replace(NUMBER, maximalNumber);
    }
  }
  const costs = {
    parts: '1000000',
    services: '500000',
    stooring: '250000',
    document: null,
    total: '1750000',
  };
  return {
    ...normalDocumentFixture,
    head: {
      ...normalDocumentFixture.head,
      number: maximalNumber,
      notFinal: false,
      title: 'Maximal fixture with a very long title that still fits the header',
    },
    description: 'x'.repeat(500),
    steps,
    costs,
    execution: {
      totalWorkingSeconds: 28828,
      totalPausedSeconds: 240,
      totalWaitingSeconds: 1440,
      leadSeconds: 4000,
      creationWaitSeconds: 60,
      completionWaitSeconds: null,
    },
    placement: { rows: [], drawing: false },
    completionCap: null,
    creationCap: {
      ...cap(
        'APPROVED',
        'Creation',
        'Hendra W.',
        'SPV20001',
        'Supervisor',
        '2026-10-30T08:12:00+07:00',
      ),
      context: `Creation · ${maximalNumber}`,
    },
    checksum: 'ABCDEF12' + '0'.repeat(56),
  };
})();

/* ------------------------------------------------------------------ *
 * TASK-216 (DEC-173, DEC-174): the version 2 fixtures. The v1 fixtures above stay unchanged.
 * ------------------------------------------------------------------ */

type V2Extra = Pick<
  DocumentStepV2,
  'work' | 'parts' | 'notes' | 'firstActionAt' | 'stooringArea' | 'placement'
>;

const EMPTY_EXTRA: V2Extra = {
  work: [],
  parts: [],
  notes: [],
  firstActionAt: null,
  stooringArea: null,
  placement: null,
};

const NORMAL_RESULTS: Record<number, DocumentStep['rows']> = {
  1: [{ label: 'Result', value: 'Parts issued to the unit; stock balance updated.' }],
  2: [{ label: 'Result', value: 'Brake hose purchased; receipt attached.' }],
  3: [{ label: 'Result', value: 'Unit arrived at the Cikarang stooring area.' }],
  4: [{ label: 'Result', value: 'PM completed; brake adjusted; clutch inspected.' }],
  5: [{ label: 'Result', value: 'P6: T-1042 replaced by T-1099 (old tyre Worn Out).' }],
};

const NORMAL_EXTRAS: Record<number, V2Extra> = {
  1: {
    ...EMPTY_EXTRA,
    work: [
      { label: 'Task', value: 'Issue the PM parts for the unit and update the stock balance.' },
    ],
    parts: [
      { name: 'Oil filter', qty: '1' },
      { name: 'Engine oil 15W-40', qty: '18 L' },
    ],
  },
  2: {
    ...EMPTY_EXTRA,
    work: [{ label: 'Task', value: 'Buy the brake hose from the local vendor.' }],
    parts: [{ name: 'Brake hose', qty: '1' }],
    notes: ['Returned once at 08:55 (missing receipt); restarted 08:56.'],
  },
  3: {
    ...EMPTY_EXTRA,
    work: [{ label: 'Task', value: 'Transport the unit to the Cikarang stooring area.' }],
    notes: ['Paused 09:30–09:45: waiting for the vehicle (15 min).'],
    stooringArea: 'Cikarang',
  },
  4: {
    ...EMPTY_EXTRA,
    work: [{ label: 'Task', value: 'PM 10.000 km and brake check.' }],
    notes: ['Paused 12:00–13:00: break or shift ended (60 min).'],
  },
  5: {
    ...EMPTY_EXTRA,
    work: [{ label: 'Task', value: 'Replace the tyre at position P6.' }],
    parts: [{ name: 'Tyre T-1099', qty: '1' }],
    firstActionAt: '2026-10-31T08:25:00+07:00',
    placement: {
      rows: [
        {
          position: 'P6',
          type: 'Tyre',
          action: 'Replace',
          old: 'T-1042 (Worn Out)',
          new: 'T-1099',
          by: 'Fajar',
          at: '2026-10-31T08:40:00+07:00',
        },
      ],
      drawing: true,
    },
  },
};

const NORMAL_PAUSES: Record<number, DocumentStepV2['pauses']> = {
  3: [
    {
      at: '2026-10-30T09:30:00+07:00',
      reason: 'Waiting_Vehicle',
      note: 'waiting for the vehicle',
    },
  ],
  4: [{ at: '2026-10-30T12:00:00+07:00', reason: 'Break_Shift_End', note: null }],
};

const normalV2Steps: DocumentStepV2[] = normalDocumentFixture.steps.map((step) => {
  const base = { ...step, rows: NORMAL_RESULTS[step.sequenceNo] ?? step.rows };
  const extra = NORMAL_EXTRAS[step.sequenceNo] ?? EMPTY_EXTRA;
  const pauses = NORMAL_PAUSES[step.sequenceNo] ?? base.pauses;
  if (step.sequenceNo !== 5) return { ...base, ...extra, pauses } as DocumentStepV2;
  return {
    ...base,
    ...extra,
    pauses,
    tracksWorkTime: false,
    startedAt: null,
    openedAt: '2026-10-31T08:21:05+07:00',
    times: {
      ...step.times,
      workingSeconds: 0,
      waitingToStartSeconds: 235,
      pausedSeconds: 0,
      waitingVerificationSeconds: 900,
      leadSeconds: 2335,
      returns: 0,
      longestPhase: 'waitingVerification',
    },
  } as DocumentStepV2;
});

const {
  placement: _v1Placement,
  steps: _v1Steps,
  templateVersion: _v1Version,
  ...normalV2Rest
} = normalDocumentFixture;

/** DEC-173: the normal v2 document (non-monetary step assignment, 5 steps, 3 cost categories). */
export const normalDocumentV2Fixture: SpkDocumentV2 = {
  ...normalV2Rest,
  steps: normalV2Steps,
  execution: {
    totalWorkingSeconds: 12983,
    totalPausedSeconds: 2400,
    totalWaitingSeconds: 95994,
    leadSeconds: 88200,
    creationWaitSeconds: 1620,
    completionWaitSeconds: 5400,
  },
  // DEC-175: this fixture is already completed, so its completion request is approved.
  completionRequestedAt: null,
  templateVersion: 2,
};

const MAXIMAL_V2_NUMBER = 'SPK-2612089998';

const maxCapV2 = (
  action: DocumentCap['action'],
  context: string,
  name: string,
  nip: string,
  role: DocumentCap['role'],
  at: string,
): DocumentCap => ({ action, context: `${context} · ${MAXIMAL_V2_NUMBER}`, name, nip, role, at });

const maximalV2Steps: DocumentStepV2[] = Array.from({ length: 30 }, (_, index) => {
  const sequenceNo = index + 1;
  const amount = String(100000 + sequenceNo);
  const costs = {
    parts: sequenceNo % 3 === 1 ? amount : null,
    services: sequenceNo % 3 === 2 ? amount : null,
    stooring: sequenceNo % 3 === 0 ? amount : null,
    document: null,
    total: amount,
  };
  const base = step(
    sequenceNo,
    `Step ${sequenceNo} long module name`,
    'Verified',
    costs,
    {
      workingSeconds: 3600 + sequenceNo,
      waitingToStartSeconds: 60,
      pausedSeconds: 30,
      waitingVerificationSeconds: 120,
      leadSeconds: 4000,
      returns: 0,
      longestPhase: 'working',
    },
    null,
    null,
    [{ label: 'Result', value: `Result for step ${sequenceNo}` }],
  );
  return {
    ...base,
    work: [{ label: 'Task', value: `Work for step ${sequenceNo}` }],
    parts: sequenceNo % 3 === 1 ? [{ name: `Part ${sequenceNo}`, qty: '1' }] : [],
    notes: [],
    firstActionAt: null,
    stooringArea: sequenceNo % 3 === 0 ? 'Workshop' : null,
    placement: null,
    executor: maxCapV2(
      'EXECUTED',
      `Step ${sequenceNo}`,
      `Executor number ${sequenceNo}`,
      '10050',
      'Mechanic',
      '2026-10-30T08:00:00+07:00',
    ),
    verifier: maxCapV2(
      'VERIFIED',
      `Step ${sequenceNo}`,
      `Verifier number ${sequenceNo}`,
      '10051',
      'Planner',
      '2026-10-30T09:00:00+07:00',
    ),
  };
});

/** DEC-174 [B6]: the maximal v2 document with 30 cost-bearing lines across 30 steps. */
export const maximalDocumentV2Fixture: SpkDocumentV2 = {
  ...normalDocumentV2Fixture,
  head: {
    ...normalDocumentV2Fixture.head,
    number: MAXIMAL_V2_NUMBER,
    title: 'Maximal v2 fixture with a very long title that still fits the header',
    status: 'Completed',
    notFinal: false,
    reportReference: null,
  },
  description: 'x'.repeat(500),
  steps: maximalV2Steps,
  costs: {
    parts: '1000145',
    services: '1000155',
    stooring: '1000165',
    document: null,
    total: '3000465',
  },
  execution: {
    totalWorkingSeconds: 108465,
    totalPausedSeconds: 900,
    totalWaitingSeconds: 5400,
    leadSeconds: 120000,
    creationWaitSeconds: 60,
    completionWaitSeconds: null,
  },
  completionCap: null,
  creationCap: {
    ...maxCapV2(
      'APPROVED',
      'Creation',
      'Hendra W.',
      'SPV20001',
      'Supervisor',
      '2026-10-30T08:12:00+07:00',
    ),
  },
  checksum: 'ABCDEF12' + '0'.repeat(56),
  templateVersion: 2,
};

const normalWorkflowDecisions: DocumentWorkflowDecision[] = [
  {
    key: 'Step:1',
    title: 'Stock check and parts',
    mode: 'XOR',
    direction: 'Split',
    status: 'Done',
    activeBranchKeys: ['stock'],
    notTakenBranchKeys: ['purchase'],
    decider: null,
    decidedAt: '2026-10-30T08:38:40+07:00',
    source: 'Auto',
  },
  {
    key: 'Gateway:902',
    title: 'XOR split',
    mode: 'XOR',
    direction: 'Split',
    status: 'Done',
    activeBranchKeys: ['repair'],
    notTakenBranchKeys: ['skip'],
    decider: { name: 'Hendra W.', role: 'Supervisor' },
    decidedAt: '2026-10-30T09:12:00+07:00',
    source: 'Manual',
  },
];

const normalV3Steps: DocumentStepV3[] = normalDocumentV2Fixture.steps.map((step, index) => ({
  ...step,
  title: index === 0 ? 'Stock check and parts' : step.name,
  label: String(step.sequenceNo),
}));

/** TASK-318, DEC-193: the normal v3 document with frozen Titles and Workflow decisions. */
export const normalDocumentV3Fixture: SpkDocumentV3 = {
  ...normalDocumentV2Fixture,
  steps: normalV3Steps,
  workflowDecisions: normalWorkflowDecisions,
  checksum: '1234ABCD' + '0'.repeat(56),
  templateVersion: 3,
};

const maximalV3Steps: DocumentStepV3[] = maximalDocumentV2Fixture.steps.map((step, index) => ({
  ...step,
  title: `Frozen step title ${index + 1}`,
  label: String(step.sequenceNo),
}));

/** TASK-318, DEC-193: the maximal v3 document keeps 30 cost-bearing steps and adds decisions. */
export const maximalDocumentV3Fixture: SpkDocumentV3 = {
  ...maximalDocumentV2Fixture,
  steps: maximalV3Steps,
  workflowDecisions: [
    ...normalWorkflowDecisions,
    {
      key: 'Gateway:903',
      title: 'OR join',
      mode: 'OR',
      direction: 'Join',
      status: 'Locked',
      activeBranchKeys: [],
      notTakenBranchKeys: [],
      decider: null,
      decidedAt: null,
      source: null,
    },
    {
      key: 'Gateway:904',
      title: 'OR split',
      mode: 'OR',
      direction: 'Split',
      status: 'Needs_Decision',
      activeBranchKeys: [],
      notTakenBranchKeys: [],
      decider: null,
      decidedAt: null,
      source: null,
    },
    {
      key: 'Gateway:905',
      title: 'Default branch review',
      mode: 'XOR',
      direction: 'Split',
      status: 'Done',
      activeBranchKeys: ['workshop'],
      notTakenBranchKeys: ['field'],
      decider: { name: 'Sari Planner', role: 'Planner' },
      decidedAt: '2026-10-30T10:00:00+07:00',
      source: 'Default',
    },
  ],
  checksum: '5678CAFE' + '0'.repeat(56),
  templateVersion: 3,
};
