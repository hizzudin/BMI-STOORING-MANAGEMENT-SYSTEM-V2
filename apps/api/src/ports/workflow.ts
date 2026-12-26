import type { AsgStatus, JunctionMode, NextUnlock, SpkStatus, WorkflowNodeKind } from '@bmi/shared';
import type { Actor } from '../core/iam/actions.js';
import type { EngineSpkRow, EngineStepRow } from './engine.js';
import type { WorkflowGraphRows } from './workflow-data.js';

// TASK-318 (DEC-183, DEC-198): the tx-scoped runtime the approval/completion core may call. Only
// WorkflowEngine writes runtime graph state. Data-gateway row types live in workflow-data.ts.

export * from './workflow-data.js';

export interface WorkflowState extends WorkflowGraphRows {
  steps: EngineStepRow[];
}

export interface WorkflowResult {
  spk: EngineSpkRow;
  state: WorkflowState;
  openedStepIds: number[];
}

/** DEC-205/206 (S5): the revision reference TASK-611 supplies to supersedeForRevision. */
export interface RevisionRef {
  changeRequestId: number;
  revision?: number;
}

/** The methods core may call on its tx-scoped runtime. All writes stay inside WorkflowEngine. */
export interface WorkflowRuntime {
  readState(spkId: number): Promise<WorkflowState>;
  lockState(spkId: number): Promise<WorkflowState>;
  openStartSteps(spkId: number, at: Date): Promise<WorkflowResult>;
  advance(spkId: number, at: Date, actor: Actor | null): Promise<WorkflowResult>;
  supersedeForRevision(
    spkId: number,
    changedOwners: readonly { kind: WorkflowNodeKind; id: number }[],
    at: Date,
    actor: Actor | null,
    revisionRef: RevisionRef,
  ): Promise<WorkflowResult>;
}

export type { AsgStatus, JunctionMode, NextUnlock, SpkStatus };
