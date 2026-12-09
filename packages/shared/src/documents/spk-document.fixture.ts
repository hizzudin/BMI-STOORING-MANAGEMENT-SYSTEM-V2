import type { DocumentCap, DocumentStep, SpkDocument } from '../schemas/documents.js';

/** Typed dummy data (ADR-0001): never re-typed from the artboard at runtime; the tests own it. */
const cap = (
  action: DocumentCap['action'],
  context: string,
  name: string,
  nip: string,
  role: DocumentCap['role'],
  at: string,
  self: Partial<DocumentCap> = {},
): DocumentCap => ({
  action,
  context,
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
): DocumentStep => ({
  sequenceNo,
  name,
  status,
  tracksWorkTime: true,
  openedAt: '2026-10-30T08:30:00+07:00',
  startedAt: '2026-10-30T08:37:29+07:00',
  submittedAt: '2026-10-30T08:38:40+07:00',
  verifiedAt: '2026-10-30T09:10:00+07:00',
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
    number: 'SPK-2611040147',
    title: 'PM 20.000 km · brake repair',
    category: 'PM',
    priority: 'Normal',
    source: 'Manual_Planner',
    reportReference: 'RB-2611030143',
    status: 'Completed',
    notFinal: false,
  },
  creator: { name: 'Sari', role: 'Planner', nip: '10001' },
  createdAt: '2026-10-30T07:45:00+07:00',
  vehicle: { licensePlate: 'B 9012 KX', className: 'Tractor head' },
  description:
    'PM 20.000 km; brake adjustment; clutch slip on the incline. Transport to the Bekasi stooring area for the brake work.',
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
        leadSeconds: 3600,
        returns: 0,
        longestPhase: null,
      },
      cap(
        'EXECUTED',
        'Step 1',
        'Warehouse Manager Andi',
        '10020',
        'Warehouse_Manager',
        '2026-10-30T08:38:40+07:00',
      ),
      cap('VERIFIED', 'Step 1', 'Planner Sari', '10001', 'Planner', '2026-10-30T09:10:00+07:00'),
      [
        { label: 'Parts', value: 'Oil filter × 1, engine oil 15W-40 18 L' },
        { label: 'Stock', value: 'Rp 958.000' },
      ],
      [
        {
          name: 'stock-before.jpg',
          type: 'Repair_Photo',
          uploadedBy: 'Andi',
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
        leadSeconds: 8300,
        returns: 1,
        longestPhase: 'waitingVerification',
      },
      cap(
        'EXECUTED',
        'Step 2',
        'Field Coordinator Rina',
        '10021',
        'Field_Coordinator',
        '2026-10-30T09:00:00+07:00',
      ),
      cap('VERIFIED', 'Step 2', 'Planner Sari', '10001', 'Planner', '2026-10-30T09:00:00+07:00'),
      [{ label: 'Parts', value: 'Brake hose × 1 — Rp 145.000 (Field purchase)' }],
      [
        {
          name: 'receipt.jpg',
          type: 'Receipt',
          uploadedBy: 'Rina',
          at: '2026-10-30T08:55:00+07:00',
        },
      ],
    ),
    step(
      3,
      'Mobilization',
      'Verified',
      { parts: null, services: null, stooring: '250000', document: null, total: '250000' },
      {
        workingSeconds: 0,
        waitingToStartSeconds: 449,
        pausedSeconds: 0,
        waitingVerificationSeconds: 900,
        leadSeconds: 0,
        returns: 0,
        longestPhase: null,
      },
      cap('EXECUTED', 'Step 3', 'Mechanic Joko', '10030', 'Mechanic', '2026-10-30T10:00:00+07:00'),
      cap('VERIFIED', 'Step 3', 'Planner Sari', '10001', 'Planner', '2026-10-30T10:05:00+07:00'),
      [{ label: 'Stooring', value: 'Medan Baru — Rp 250.000 (location trail not printed)' }],
      [
        {
          name: 'arrival.jpg',
          type: 'Repair_Photo',
          uploadedBy: 'Joko',
          at: '2026-10-30T09:55:00+07:00',
        },
      ],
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
        leadSeconds: 1,
        returns: 0,
        longestPhase: 'paused',
      },
      cap('EXECUTED', 'Step 4', 'Mechanic Joko', '10030', 'Mechanic', '2026-10-31T14:10:05+07:00'),
      cap('VERIFIED', 'Step 4', 'Planner Sari', '10001', 'Planner', '2026-10-31T08:21:05+07:00', {
        selfVerified: true,
      }),
      [{ label: 'Service', value: 'PM 20.000 km, brake adjustment — Rp 770.000' }],
      [
        {
          name: 'service-invoice.pdf',
          type: 'Invoice',
          uploadedBy: 'Joko',
          at: '2026-10-30T14:10:00+07:00',
        },
      ],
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
        leadSeconds: 0,
        returns: 0,
        longestPhase: null,
      },
      cap('EXECUTED', 'Step 5', 'Mechanic Joko', '10030', 'Mechanic', '2026-10-30T14:30:00+07:00'),
      cap('VERIFIED', 'Step 5', 'Planner Sari', '10001', 'Planner', '2026-10-30T15:00:00+07:00'),
      [{ label: 'Placement', value: 'P6 replaced T 1042 with T 1099 (old Worn Out)' }],
      [
        {
          name: 'placement.jpg',
          type: 'Repair_Photo',
          uploadedBy: 'Joko',
          at: '2026-10-30T08:42:00+07:00',
        },
      ],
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
    totalWorkingSeconds: 15154,
    totalPausedSeconds: 4800,
    totalWaitingSeconds: 2512,
    leadSeconds: 91200,
    creationWaitSeconds: 1320,
    completionWaitSeconds: 5400,
  },
  placement: {
    rows: [
      {
        position: 'P6',
        type: 'T 1099 / T 1042',
        action: 'Replace',
        old: 'Worn Out',
        new: 'T 1099',
        by: 'Mechanic Joko',
        at: '2026-10-30T08:40:00+07:00',
      },
    ],
    drawing: true,
  },
  creationCap: cap(
    'APPROVED',
    'Creation',
    'Supervisor Budi S.',
    '10010',
    'Supervisor',
    '2026-10-30T08:12:00+07:00',
  ),
  completionCap: cap(
    'APPROVED',
    'Completion',
    'Supervisor Budi S.',
    '10010',
    'Supervisor',
    '2026-10-30T16:00:00+07:00',
  ),
  checksum: '9F3A2B7C' + '0'.repeat(56),
  templateVersion: 1,
};

// One entered start and one open phase exercise the DEC-172 marks without changing the normal layout.
const thirdStep = normalDocumentFixture.steps[2];
if (thirdStep) thirdStep.enteredLate = true;

/** The maximal fixture of DEC-172 [B9]: 8 steps, a 500-character description and 30 cost rows. */
export const maximalDocumentFixture: SpkDocument = (() => {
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
        longestPhase: null,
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
      number: 'SPK-2611-MAX',
      notFinal: false,
      title: 'Maximal fixture with a very long title that still fits the header',
    },
    description: 'x'.repeat(500),
    steps,
    costs,
    execution: {
      totalWorkingSeconds: 28832,
      totalPausedSeconds: 240,
      totalWaitingSeconds: 1440,
      leadSeconds: 4000,
      creationWaitSeconds: 60,
      completionWaitSeconds: null,
    },
    placement: { rows: [], drawing: false },
    completionCap: null,
    creationCap: cap(
      'APPROVED',
      'Creation',
      'Supervisor Budi S.',
      '10010',
      'Supervisor',
      '2026-10-30T08:12:00+07:00',
    ),
    checksum: 'ABCDEF12' + '0'.repeat(56),
  };
})();
