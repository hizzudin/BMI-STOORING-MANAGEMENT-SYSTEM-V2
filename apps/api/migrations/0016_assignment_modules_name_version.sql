-- TASK-215 (REQ-REG-008, DEC-150, DEC-151): the Settings Modules screen edits a module's name and
-- its place in the Create SPK palette. The row gets the optimistic lock (NFR-03, §9.6 OL), a name
-- unique regardless of case, and its palette places numbered 1 to n so no two rows tie.

ALTER TABLE assignment_modules ADD COLUMN version INT NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX uq_assignment_modules_name ON assignment_modules (lower(name));

-- renumber:start
UPDATE assignment_modules m
SET sort_order = r.n
FROM (
  SELECT id, row_number() OVER (ORDER BY sort_order, name, id) AS n FROM assignment_modules
) r
WHERE m.id = r.id;
-- renumber:end
