import {
  parseDecimal,
  SPK_DOCUMENT_TEMPLATE_VERSION,
  type DocumentCap,
  type DocumentStep,
  type DocumentStepCosts,
  type SpkDocument,
  type SpkDocumentAction,
  type SpkPriority,
} from '@bmi/shared';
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
): DocumentCap => ({
  action,
  context,
  name: person.name,
  nip: person.nip,
  role: person.role,
  at: iso(at) ?? new Date(0).toISOString(),
  ...self,
});

/**
 * DEC-172 [N8]: the typed document action, computed by the same `spk.view` policy as the route and
 * never from a role name.
 */
export function documentActions(canView: boolean): SpkDocumentAction[] {
  return canView ? ['download'] : [];
}

/** One step of the model: its clock, costs, files, module rows and the two system caps. */
async function stepOf(
  source: DocumentStepSource,
  sourceSpkId: number,
  catalog: ModuleCatalog,
  tx: TxHandle,
  now: Date,
): Promise<DocumentStep> {
  const times = documentStepTimes(
    { tracksWorkTime: source.tracksWorkTime, status: source.status, events: source.events },
    now,
  );
  const rowsHook = catalog.documentRowsOf(source.module);
  const rows = rowsHook
    ? await rowsHook(tx, {
        spkId: sourceSpkId,
        stepId: source.id,
        sequenceNo: source.sequenceNo,
        stepConfig: source.stepConfig,
        now,
      })
    : [];
  const costs: DocumentStepCosts = {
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
      ? cap(source.executedBy, 'EXECUTED', `Step ${source.sequenceNo}`, times.submittedAt)
      : null,
    verifier: source.verifiedBy
      ? cap(source.verifiedBy, 'VERIFIED', `Step ${source.sequenceNo}`, times.verifiedAt, {
          selfVerified: source.selfVerified,
        })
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
      ? cap(source.creationApproval.by, 'APPROVED', 'Creation', source.creationApproval.at, {
          selfApproved: source.creationApproval.selfApproved,
        })
      : null,
    completionCap: source.completionApproval
      ? cap(source.completionApproval.by, 'APPROVED', 'Completion', source.completionApproval.at, {
          selfApproved: source.completionApproval.selfApproved,
        })
      : null,
  };
}

export async function buildSpkDocument(
  source: DocumentSource,
  catalog: ModuleCatalog,
  tx: TxHandle,
  now: Date,
  templateVersion: number = SPK_DOCUMENT_TEMPLATE_VERSION,
  checksum: string | null = null,
): Promise<SpkDocument> {
  const steps = await Promise.all(
    source.steps.map((step) => stepOf(step, source.spk.id, catalog, tx, now)),
  );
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
  const costs = {
    parts: source.costs.parts,
    services: source.costs.services,
    document: source.costs.document,
    stooring: source.costs.stooring,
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
      completionWaitSeconds:
        source.completionApproval && source.completionRequestedAt
          ? secondsBetween(source.completionRequestedAt, source.completionApproval.at)
          : null,
    },
    placement: {
      rows: source.placement.rows.map((row) => ({
        position: row.position,
        type: row.type,
        action: row.action,
        old: row.old,
        new: row.new,
        by: row.by,
        at: row.at,
      })),
      drawing: source.placement.drawing,
    },
    creationCap,
    completionCap,
    checksum,
    templateVersion,
  };
}
