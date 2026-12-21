import {
  SPK_TABS,
  stepLabels,
  type CompletionAction,
  type CompletionBlock,
  type Role,
  type SpkHeader,
  type SpkDetail,
  type WorkflowRuntimeState,
  type SpkDetailStep,
  type SpkListItem,
  type SpkListQuery,
  type SpkListResponse,
  type SpkPriority,
  type SpkStatus,
  type SpkTab,
  type SpkTabCounts,
} from '@bmi/shared';
import type {
  PersonRow,
  SpkGateway,
  SpkGateways,
  SpkListFilter,
  SpkListRow,
  SpkRow,
  SpkStepRow,
} from '../../ports/spks.js';
import type { ClockPort } from '../../ports/clock.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import {
  ActionRefusedError,
  allowedActions,
  NOT_ALLOWED,
  refusalOf,
  type Actor,
} from '../iam/actions.js';
import { plannerApprovalOn } from '../iam/capabilities.js';
import { APPROVAL_POLICIES, type ApprovalItem } from '../approvals/can-approve.js';
import { stepPolicies, type StepItem } from '../steps/step-policies.js';
import { timeEventView } from '../steps/step-time-view.js';
import type { ModuleCatalog } from '../../ports/registry.js';
import {
  COMPLETION_REQUEST_POLICY,
  completionRefusal,
  type CompletionRecord,
} from './completion-policies.js';
import { workflowView } from '../steps/workflow-view.js';
import { SPK_POLICIES, SpkNotFoundError } from './spk-service.js';

/** REQ-SPK-010: the statuses of each tab; My steps and All take every status. */
const TAB_STATUSES: Record<Exclude<SpkTab, 'mine' | 'all'>, readonly SpkStatus[]> = {
  active: ['Active', 'In_Progress', 'Pending_Verification', 'Pending_Amendment'],
  draft: ['Draft'],
  pending: ['Pending_Approval'],
  rejected: ['Rejected'],
  completed: ['Completed'],
  cancelled: ['Cancelled'],
};

const roleLabel = (role: Role) => role.replace(/_/g, ' ');
const personLabel = (person: PersonRow) =>
  person.role ? `${roleLabel(person.role)} ${person.name}` : person.name;
const iso = (date: Date | null) => (date ? date.toISOString() : null);
const cents = (amount: string) => Math.round(Number(amount) * 100);

/** REQ-SPK-010, REQ-SPK-011, REQ-SPK-015, DEC-127: SPKList and SPKDetail (read only). */
export class SpkListService {
  private readonly stepPolicies: ReturnType<typeof stepPolicies>;

  /** DEC-149: the module catalog through its port, for each step's execute capability. */
  constructor(
    private readonly unitOfWork: UnitOfWork<SpkGateways>,
    private readonly catalog: ModuleCatalog,
    private readonly clock: ClockPort,
  ) {
    this.stepPolicies = stepPolicies(catalog.executeCapabilities());
  }

  private step(
    actor: Actor,
    spkStatus: SpkStatus,
    row: SpkStepRow,
    label = String(row.sequenceNo),
  ): SpkDetailStep {
    return stepOf(this.stepPolicies, this.catalog, actor, spkStatus, row, label);
  }

  list(actor: Actor, query: SpkListQuery): Promise<SpkListResponse> {
    this.requireView(actor);
    return this.unitOfWork.run(async ({ spks }) => {
      const common: SpkListFilter = {
        ...(query.search ? { search: query.search } : {}),
        ...(query.type ? { category: query.type } : {}),
        ...(query.vehicleId !== undefined ? { vehicleId: query.vehicleId } : {}),
      };
      const filterOf = (tab: SpkTab): SpkListFilter => {
        if (tab === 'all') return common;
        if (tab === 'mine') {
          const roles = actor.user.role ? [actor.user.role] : [];
          return { ...common, mineOf: { userId: actor.user.id, roles } };
        }
        return { ...common, statuses: TAB_STATUSES[tab] };
      };
      const tabCounts = await this.counts(spks, filterOf);
      const total = tabCounts[query.tab];
      const rows = await spks.listPage(filterOf(query.tab), {
        offset: (query.page - 1) * query.pageSize,
        limit: query.pageSize,
      });
      return {
        items: rows.map((row) => this.item(actor, row)),
        tabCounts,
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        },
        vehicles: await spks.vehiclesWithSpks(),
        allowedActions: actor.capabilities.has('spk.create') ? ['create'] : [],
      };
    });
  }

  detail(actor: Actor, id: number): Promise<SpkDetail> {
    this.requireView(actor);
    return this.unitOfWork.run(async ({ spks, plannerApproval }) => {
      const row = await spks.detail(id);
      if (!row) throw new SpkNotFoundError();
      const { labor, parts, document, stooring } = row.costs;
      const total = [labor, parts, document, stooring].reduce((sum, c) => sum + cents(c), 0);
      const labels = taskStepLabels(row.steps, row.workflow.edges);
      return {
        spk: this.spk(actor, row),
        vehicle: {
          id: row.vehicle.id,
          licensePlate: row.vehicle.licensePlate,
          className: row.vehicle.className,
          unitKind: row.vehicleUnitKind,
          currentOdometer: row.vehicleOdometer,
        },
        createdBy: row.creator,
        steps: row.steps.map((one) => this.step(actor, row.status, one, labels.get(one.id))),
        // TASK-204 (DEC-152): the History tab's step events, correctable by step.correct_time.
        timeEvents: row.timeEvents.flatMap((event) => {
          const step = row.steps.find((one) => one.id === event.stepId);
          if (!step) return [];
          const correctable = this.step(
            actor,
            row.status,
            step,
            labels.get(step.id),
          ).allowedActions.includes('correctTime');
          return [
            timeEventView(
              event,
              step,
              correctable,
              labels.get(step.id),
              step.title?.trim() || step.name,
            ),
          ];
        }),
        // DEC-167 [N15]: the wire row carries the schema's fields only (no `actedById`).
        approvals: row.approvals.map((approval) => ({
          stage: approval.stage,
          action: approval.action,
          by: approval.by,
          actedAt: approval.actedAt.toISOString(),
          note: approval.note,
          selfApproved: approval.selfApproved,
        })),
        costs: { labor, parts, document, stooring, total: (total / 100).toFixed(2) },
        completion: await this.completionOf(actor, row, plannerApproval),
        workflow: workflowView(
          {
            steps: row.steps,
            workflow: row.workflow,
            events: row.workflowEvents,
            people: row.workflowPeople,
          },
          actor,
        ),
      };
    });
  }

  /**
   * DEC-166, DEC-167 [S4]: the completion card's actions and its disabled reason, from the same two
   * policies the server checks, so the buttons and the refusals agree. The Planner switch is read
   * inside the transaction; `requestedById` is the last Request_Completion row.
   */
  private async completionOf(
    actor: Actor,
    row: {
      status: SpkStatus;
      completionRequestedAt: Date | null;
      createdBy: number;
      steps: readonly SpkStepRow[];
      approvals: readonly { stage: string; action: string; actedById: number }[];
      workflow: WorkflowRuntimeState;
    },
    plannerApproval: SpkGateways['plannerApproval'],
  ): Promise<CompletionBlock> {
    const state = await plannerApproval.read();
    const plannerKinds = plannerApprovalOn(state, this.clock.now()) ? state.kinds : [];
    const asked =
      row.approvals.findLast(
        (approval) => approval.stage === 'Completion' && approval.action === 'Request_Completion',
      ) ?? null;
    const record: CompletionRecord = {
      status: row.status,
      completionRequestedAt: row.completionRequestedAt,
      steps: row.steps,
      workflow: row.workflow,
    };
    const item: ApprovalItem = {
      kind: 'spk_completion',
      ownerId: row.createdBy,
      requestedById: asked?.actedById ?? null,
      waiting: row.status === 'Pending_Verification' && row.completionRequestedAt !== null,
      plannerKinds,
    };
    const actions: CompletionAction[] = [];
    if (refusalOf(COMPLETION_REQUEST_POLICY, actor, record, 'request') === null) {
      actions.push('request');
    }
    actions.push(...allowedActions(APPROVAL_POLICIES, actor, item));
    return { refusal: completionRefusal(actor, record), allowedActions: actions };
  }

  /** Every tab counts under the same search, type and vehicle (DEC-127). */
  private async counts(
    spks: SpkGateway,
    filterOf: (tab: SpkTab) => SpkListFilter,
  ): Promise<SpkTabCounts> {
    // One after another: the queries share the transaction's connection.
    const counts: Partial<SpkTabCounts> = {};
    for (const tab of SPK_TABS) counts[tab] = await spks.countMatching(filterOf(tab));
    return counts as SpkTabCounts;
  }

  private item(actor: Actor, row: SpkListRow): SpkListItem {
    const current = row.currentStep;
    return {
      ...this.spk(actor, row),
      currentStep: current
        ? {
            sequenceNo: current.sequenceNo,
            label: row.stepLabels?.get(current.id) ?? String(current.sequenceNo),
            title: current.title?.trim() || current.name,
            name: current.name,
            status: current.status,
          }
        : null,
      // DEC-129: a Rejected SPK waits on its creator; SPKRejected shows the reason.
      waitingOn: waitingOn(row),
    };
  }

  private spk(actor: Actor, row: SpkRow): SpkHeader {
    return {
      id: row.id,
      spkNumber: row.spkNumber,
      vehicle: { ...row.vehicle },
      title: row.title,
      category: row.category,
      priority: row.priority as SpkPriority,
      requiresDowntime: row.requiresDowntime,
      description: row.description,
      requestSource: row.requestSource,
      status: row.status,
      presetId: row.presetId,
      stepCount: row.stepCount,
      version: row.version,
      allowedActions: allowedActions(SPK_POLICIES, actor, row),
    };
  }

  private requireView(actor: Actor): void {
    if (!actor.capabilities.has('spk.view')) throw new ActionRefusedError('view', NOT_ALLOWED);
  }
}

/** specs/design.md 5.11: who the SPK waits on, from its status and its current step. */
function waitingOn(row: SpkListRow): string | null {
  const current = row.currentStep;
  switch (row.status) {
    case 'Draft':
    case 'Rejected':
    case 'Pending_Amendment':
      return personLabel(row.creator);
    case 'Pending_Approval':
      return 'Approvers';
    case 'Active':
    case 'In_Progress':
      if (!current) return null;
      return current.assignee
        ? personLabel(current.assignee)
        : current.executorRoles.map(roleLabel).join(', ');
    case 'Pending_Verification':
      return current ? roleLabel(current.verifierRole) : null;
    default:
      return null;
  }
}

/** DEC-93: the step's allowedActions come from the policy table the engine route checks. */
function stepOf(
  policies: ReturnType<typeof stepPolicies>,
  catalog: ModuleCatalog,
  actor: Actor,
  spkStatus: SpkStatus,
  row: SpkStepRow,
  label = String(row.sequenceNo),
): SpkDetailStep {
  const item: StepItem = {
    spkStatus,
    module: row.module,
    status: row.status,
    executorRoles: row.executorRoles,
    executeCapability: catalog.executeCapabilityOf(row.module),
    tracksWorkTime: row.tracksWorkTime,
    paused: row.paused,
    hasTimeEvents: row.hasTimeEvents,
    assignedTo: row.assignedTo,
    assigneeName: row.assignee?.name ?? null,
    executedBy: row.executedBy,
  };
  return {
    id: row.id,
    sequenceNo: row.sequenceNo,
    label,
    title: row.title?.trim() || row.name,
    name: row.name,
    status: row.status,
    executorRoles: row.executorRoles,
    assignee: row.assignee,
    openedAt: iso(row.openedAt),
    submittedAt: iso(row.submittedAt),
    verifiedAt: iso(row.verifiedAt),
    verifiedBy: row.verifiedBy,
    selfVerified: row.selfVerified,
    returnCount: row.attemptNo - 1,
    // SM-STEP "Open, shown as Returned": not yet submitted in an attempt after a Return.
    returned: row.attemptNo > 1 && (row.status === 'Open' || row.status === 'In_Progress'),
    icon: row.icon,
    allowedActions: allowedActions(policies, actor, item),
  };
}

/** TASK-318: derived start labels for a read row and its saved graph edges. */
function taskStepLabels(
  steps: readonly { id: number; sequenceNo: number }[],
  edges: readonly {
    fromKind: 'Step' | 'Gateway';
    fromId: number;
    toKind: 'Step' | 'Gateway';
    toId: number;
  }[],
): Map<number, string> {
  return stepLabels({
    steps,
    edges: edges.map((edge) => ({
      fromKey: `${edge.fromKind}:${edge.fromId}`,
      toKey: `${edge.toKind}:${edge.toId}`,
    })),
  });
}
