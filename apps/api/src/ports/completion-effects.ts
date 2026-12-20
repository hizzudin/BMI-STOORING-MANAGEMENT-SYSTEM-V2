/**
 * TX-13, DEC-166, DEC-167: the effects of T13, called in this order inside the completion
 * transaction, after the SPK is Completed and the audit record is written. Each is filled by the
 * task that owns its tables; until then `NoCompletionEffectsYet` does nothing. A method must not
 * lock the SPK again: the service already holds it (lock order SPK, steps, then these tables).
 */
export interface CompletionEffects {
  /**
   * TASK-318, DEC-191/DEC-198: the first effect after the Completed stamp, the approval row and
   * the audit, still before COMMIT. TASK-328 replaces this no-op with the SPK-route Stock Opname
   * posting; a throw rolls the whole completion back.
   */
  postStockOpnameOnCompletion(spkId: number, actor: Actor, at: Date): Promise<void>;
  /** TASK-604: the derived vehicle status and OFF (SM-VEH, DEC-92). */
  recalculateVehicleStatus(vehicleId: number, at: Date): Promise<void>;
  /** TASK-513: reset the linked `vehicle_part_items` (REQ-BSL-006). */
  resetPartItems(spkId: number, at: Date): Promise<void>;
  /** TASK-513: the tyres still Issued to the SPK return to In_Stock (event Released). */
  releaseIssuedTyres(spkId: number, at: Date): Promise<void>;
  /** TASK-513: the parts bought in a Part Purchase step become issued (REQ-PUR-009). */
  markPurchasedPartsAsIssued(spkId: number, at: Date): Promise<void>;
  /** TASK-702: the invoice draft and its lines (TX-19, REQ-BIL-002). */
  billCompletedSpk(spkId: number, at: Date): Promise<void>;
  /**
   * TASK-212 (DEC-172 [B2]): the frozen `spk_documents` row, after `billCompletedSpk` and still in
   * TX-13. It builds the model from the same transaction's rows and the module catalog; a throw rolls
   * the whole completion back.
   */
  freezeSpkDocument(spkId: number, at: Date): Promise<void>;
}
import type { Actor } from '../core/iam/actions.js';
