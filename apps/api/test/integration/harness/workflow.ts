import { testPool } from './database.js';

/**
 * TASK-318: direct test fixtures that write steps in sequence order must also write their linear
 * edges. The production backfill runs once at migration 0026; rows inserted afterwards need their
 * explicit chain, because the engine has no implicit "no edges means linear" reading.
 */
export async function insertLinearWorkflowEdges(spkId: number): Promise<void> {
  await testPool().query(
    `WITH chain AS (
       SELECT spk_id, id, opened_at,
              LAG(id) OVER (PARTITION BY spk_id ORDER BY sequence_no) AS previous_id
       FROM spk_assignments WHERE spk_id = $1
     )
     INSERT INTO spk_workflow_edges
       (spk_id, from_kind, from_id, to_kind, to_id, branch_key, condition, is_default, active, condition_result)
     SELECT spk_id, 'Step', previous_id, 'Step', id, NULL, NULL, false,
            CASE WHEN opened_at IS NOT NULL THEN true ELSE NULL END, NULL
     FROM chain
     WHERE previous_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM spk_workflow_edges WHERE spk_id = $1)`,
    [spkId],
  );
}
