-- TASK-204, specs/design.md 5.28 (DEC-152, DEC-153): the step time log.
-- Two parts, each between markers so its integration test runs it alone.

-- permissions:start
-- DEC-152: step.correct_time, held by the System Admin only and locked for every role (2.2, 2.4).
-- defaultRolePermissions() of @bmi/shared holds the same rows; role-permissions.test.ts keeps them equal.
INSERT INTO role_permissions (role, permission_code, allowed, is_locked) VALUES
  ('Planner', 'step.correct_time', false, true),
  ('Mechanic', 'step.correct_time', false, true),
  ('Warehouse_Manager', 'step.correct_time', false, true),
  ('Supervisor', 'step.correct_time', false, true),
  ('GM', 'step.correct_time', false, true),
  ('System_Admin', 'step.correct_time', true, true),
  ('Access_Manager', 'step.correct_time', false, true),
  ('Driver', 'step.correct_time', false, true),
  ('Field_Coordinator', 'step.correct_time', false, true),
  ('Accounting', 'step.correct_time', false, true)
ON CONFLICT (role, permission_code) DO NOTHING;
-- permissions:end

-- backfill:start
-- DEC-153 (review 9): a step opened before TASK-204 has opened_at but no Open event, so it has no
-- attempt start. Its Open event is written once, at its opened_at, by the System (actor NULL).
INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at)
SELECT a.id, 1, 'Open', a.opened_at, a.opened_at
FROM spk_assignments a
WHERE a.opened_at IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM step_time_events e WHERE e.assignment_id = a.id AND e.event = 'Open'
  )
ORDER BY a.id;
-- backfill:end
