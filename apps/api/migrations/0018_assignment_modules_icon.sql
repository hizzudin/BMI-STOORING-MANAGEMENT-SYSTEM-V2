-- TASK-207 (DEC-159, REQ-SPK-017): the Create SPK palette shows each module with its icon, a web
-- kit icon name (§9.6). NULL shows the generic icon; a module's own migration sets its icon.

ALTER TABLE assignment_modules ADD COLUMN icon VARCHAR(40);
