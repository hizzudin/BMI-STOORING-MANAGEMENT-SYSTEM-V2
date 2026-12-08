import type { CompletionEffects } from '../../ports/completion-effects.js';

/**
 * DEC-166, DEC-167: the completion effects before their tables and tasks exist, as
 * `NoCancelStepsYet` does for TX-14 (DEC-140). Each later task replaces one method and adds its
 * test where the effect lives: TASK-604 the vehicle status, TASK-513 the part items and tyres,
 * TASK-702 the invoice.
 */
export class NoCompletionEffectsYet implements CompletionEffects {
  async recalculateVehicleStatus(_vehicleId: number, _at: Date): Promise<void> {}

  async resetPartItems(_spkId: number, _at: Date): Promise<void> {}

  async releaseIssuedTyres(_spkId: number, _at: Date): Promise<void> {}

  async markPurchasedPartsAsIssued(_spkId: number, _at: Date): Promise<void> {}

  async billCompletedSpk(_spkId: number, _at: Date): Promise<void> {}
}
