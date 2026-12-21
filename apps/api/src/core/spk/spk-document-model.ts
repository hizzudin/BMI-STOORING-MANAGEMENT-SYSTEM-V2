import {
  parseDecimal,
  type DocumentCap,
  type DocumentStepV2,
  type DocumentStepV3,
  type DocumentWorkflowDecision,
  type SpkDocumentAction,
  type SpkDocumentV3,
  type SpkPriority,
} from '@bmi/shared';
import type { Actor } from '../iam/actions.js';
import type {
  DocumentPerson,
  DocumentSource,
  DocumentStepSource,
} from '../../ports/spk-documents.js';
import type { ModuleCatalog } from '../../ports/registry.js';
import type { TxHandle } from '../../ports/unit-of-work.js';
import { documentStepTimes } from './spk-document-times.js';

/**
 * TASK-212 (DEC-171, DEC-172): the pure builder of the one document model. It reads no database
 * itself; the source gateway hands it the rows, the module catalog hands it each step's completion
 * rows, and the clock is `now`. The same input and template version always give the same model.
 */

const SECOND = 1000;

const secondsBetween = (from: Date, to: Date): number =>
  Math.max(0, Math.round((to.getTime() - from.getTime()) / SECOND));

const iso = (at: Date | null): string | null => at?.toISOString() ?? null;

const sum = (values: readonly (string | null)[]): string => {
  const present = values.filter((value): value is string => value !== null);
  if (present.length === 0) return '0';
  return present
    .reduce((total, value) => total.plus(parseDecimal(value)), parseDecimal(0))
    .toFixed(2);
};

const cap = (
  person: DocumentPerson,
  action: DocumentCap['action'],
  context: string,
  at: Date | null,
  self: Partial<DocumentCap> = {},
  /** DEC-172 (M10): the stored approval role wins over the user's current role. */
  storedRole?: DocumentCap['role'],
): DocumentCap => ({
  action,
  context,
  name: person.name,
  nip: person.nip,
  role: storedRole ?? person.role,
  // C2: no fabricated time; an action without its event prints `—` in the cap.
  at: iso(at),
  ...self,
});

/** DEC-171 (I1): the cap context carries the step or approval and the SPK number, max 40 chars. */
const capContext = (label: string, spkNumber: string): string => `${label} · ${spkNumber}`;

/**
 * DEC-172 [N8]: the typed document action, computed by the same `spk.view` policy as the route and
 * never from a role name.
 */
export function documentActions(canView: boolean): SpkDocumentAction[] {
  return canView ? ['download'] : [];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** DEC-174 [B3]: the work is the module's creation labels with only the step's details values. */
function workRowsOf(source: DocumentStepSource): DocumentStepV2['work'] {
  const details =
    isRecord(source.stepConfig) && isRecord(source.stepConfig.details)
      ? source.stepConfig.details
      : {};
  const rows: DocumentStepV2['work'] = [];
  for (const field of source.creationSchema ?? []) {
    const value = details[field.key];
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      continue;
    }
    rows.push({ label: field.label, value: String(value) });
  }
  return rows;
}

/** DEC-174 [B4]: the real notes of the step time events, only when present. */
const noteRowsOf = (source: DocumentStepSource): string[] =>
  source.events.flatMap((event) => (event.note && event.note.trim() !== '' ? [event.note] : []));

/** One step of the version 2 model: the assignment, the results, the caps and the two waits. */
async function stepOf(
  source: DocumentStepSource,
  sourceSpkId: number,
  spkNumber: string,
  catalog: ModuleCatalog,
  tx: TxHandle,
  now: Date,
  actor: Actor | null,
): Promise<DocumentStepV2> {
  const times = documentStepTimes(
    {
      tracksWorkTime: source.tracksWorkTime,
      status: source.status,
      events: source.events,
      firstActionAt: source.firstActionAt,
    },
    now,
  );
  const rowsHook = catalog.documentRowsOf(source.module);
  const rows = rowsHook
    ? await rowsHook(tx, {
        spkId: sourceSpkId,
        stepId: source.id,
        sequenceNo: source.sequenceNo,
        stepConfig: source.stepConfig,
        actor,
        now,
      })
    : [];
  const costs = {
    parts: source.partsCost,
    services: null,
    stooring: source.stooringFee,
    document: null,
    total: sum([source.partsCost, source.stooringFee]),
  };
  return {
    sequenceNo: source.sequenceNo,
    name: source.name,
    status: source.status,
    tracksWorkTime: source.tracksWorkTime,
    openedAt: iso(times.openedAt),
    startedAt: iso(times.startedAt),
    submittedAt: iso(times.submittedAt),
    verifiedAt: iso(times.verifiedAt),
    attemptNo: times.attemptNo,
    returnCount: times.returns,
    pauses: times.paused.map((pause) => ({
      at: pause.at.toISOString(),
      reason: pause.reason,
      note: pause.note,
    })),
    rows,
    work: workRowsOf(source),
    parts: source.partLines.map((part) => ({ name: part.name, qty: part.qty })),
    notes: noteRowsOf(source),
    firstActionAt: iso(times.firstActionAt),
    stooringArea: source.stooringArea,
    // DEC-174 [S2]: a generic per-step read; only the step that carries a snapshot prints it.
    placement: source.placement,
    files: source.files.map((file) => ({
      name: file.name,
      type: file.type,
      uploadedBy: file.uploadedBy,
      at: file.at.toISOString(),
    })),
    costs,
    times: {
      workingSeconds: times.workingSeconds,
      waitingToStartSeconds: times.waitingToStartSeconds,
      pausedSeconds: times.pausedSeconds,
      waitingVerificationSeconds: times.waitingVerificationSeconds,
      leadSeconds: times.leadSeconds,
      returns: times.returns,
      longestPhase: times.longestPhase,
    },
    enteredLate: times.enteredLate,
    inProgress: times.inProgress,
    executor: source.executedBy
      ? cap(
          source.executedBy,
          'EXECUTED',
          capContext(`Step ${source.sequenceNo}`, spkNumber),
          times.submittedAt,
        )
      : null,
    verifier: source.verifiedBy
      ? cap(
          source.verifiedBy,
          'VERIFIED',
          capContext(`Step ${source.sequenceNo}`, spkNumber),
          times.verifiedAt,
          { selfVerified: source.selfVerified },
        )
      : null,
  };
}

/** DEC-171: the creation cap above the step rows, the completion cap at the very bottom. */
function approvalCap(source: DocumentSource): {
  creationCap: DocumentCap | null;
  completionCap: DocumentCap | null;
} {
  return {
    creationCap: source.creationApproval
      ? cap(
          source.creationApproval.by,
          'APPROVED',
          capContext('Creation', source.spk.spkNumber),
          source.creationApproval.at,
          { selfApproved: source.creationApproval.selfApproved },
          source.creationApproval.approverRole,
        )
      : null,
    completionCap: source.completionApproval
      ? cap(
          source.completionApproval.by,
          'APPROVED',
          capContext('Completion', source.spk.spkNumber),
          source.completionApproval.at,
          { selfApproved: source.completionApproval.selfApproved },
          source.completionApproval.approverRole,
        )
      : null,
  };
}

export async function buildSpkDocument(
  source: DocumentSource,
  catalog: ModuleCatalog,
  tx: TxHandle,
  now: Date,
  checksum: string | null = null,
  actor: Actor | null = null,
): Promise<SpkDocumentV3> {
  const stepBodies = await Promise.all(
    source.steps.map((step) =>
      stepOf(step, source.spk.id, source.spk.spkNumber, catalog, tx, now, actor),
    ),
  );
  const steps: DocumentStepV3[] = stepBodies.map((step, index) => ({
    ...step,
    title: source.steps[index]?.title?.trim() || step.name,
    label:
      (source.steps[index]?.id !== undefined
        ? source.stepLabels.get(source.steps[index]?.id as number)
        : undefined) ?? String(step.sequenceNo),
  }));
  const workflowDecisions: DocumentWorkflowDecision[] = source.workflowDecisions.map(
    (decision) => ({
      ...decision,
      decider: decision.decider
        ? { name: decision.decider.name, role: decision.decider.role }
        : null,
      decidedAt: iso(decision.decidedAt),
    }),
  );
  // DEC-174 [S2]: the placement is per step, only on the step whose read carries a snapshot; the
  // model never names a module, so a new module brings its placement without an engine change.
  const { creationCap, completionCap } = approvalCap(source);
  const opened = steps
    .map((step) => step.openedAt)
    .filter((value): value is string => value !== null)
    .sort()[0];
  const unverified = steps.some((step) => step.verifiedAt === null);
  const lastVerified = steps
    .map((step) => step.verifiedAt)
    .filter((value): value is string => value !== null)
    .sort()
    .at(-1);
  const moneyOrNull = (value: string | null): string | null =>
    value === null || parseDecimal(value).eq(0) ? null : value;
  const costs = {
    parts: moneyOrNull(source.costs.parts),
    services: moneyOrNull(source.costs.services),
    document: moneyOrNull(source.costs.document),
    stooring: moneyOrNull(source.costs.stooring),
    total: sum(Object.values(source.costs)),
  };
  return {
    head: {
      number: source.spk.spkNumber,
      title: source.spk.title,
      category: source.spk.category,
      priority: source.spk.priority as SpkPriority,
      source: source.spk.source,
      reportReference: source.spk.reportReference,
      status: source.spk.status,
      notFinal: source.spk.status !== 'Completed',
    },
    creator: {
      name: source.creator.name,
      role: source.creator.role,
      nip: source.creator.nip,
    },
    createdAt: source.spk.createdAt.toISOString(),
    vehicle: source.spk.vehicle,
    description: source.spk.description,
    steps,
    workflowDecisions,
    costs,
    execution: {
      totalWorkingSeconds: steps.reduce((total, step) => total + step.times.workingSeconds, 0),
      totalPausedSeconds: steps.reduce((total, step) => total + step.times.pausedSeconds, 0),
      totalWaitingSeconds: steps.reduce(
        (total, step) =>
          total + step.times.waitingToStartSeconds + step.times.waitingVerificationSeconds,
        0,
      ),
      leadSeconds:
        opened === undefined
          ? null
          : secondsBetween(
              new Date(opened),
              unverified || lastVerified === undefined ? now : new Date(lastVerified),
            ),
      creationWaitSeconds: source.creationApproval
        ? secondsBetween(source.spk.createdAt, source.creationApproval.at)
        : null,
      // DEC-175: a request that is not yet approved keeps its elapsed wait, never a fabricated 0.
      completionWaitSeconds:
        source.completionApproval && source.completionRequestedAt
          ? secondsBetween(source.completionRequestedAt, source.completionApproval.at)
          : source.completionRequestedAt
            ? secondsBetween(source.completionRequestedAt, now)
            : null,
    },
    creationCap,
    completionCap,
    /** DEC-175: requested-but-not-approved prints its pending state and elapsed wait. */
    completionRequestedAt: iso(source.completionRequestedAt),
    checksum,
    templateVersion: 3,
  };
}
