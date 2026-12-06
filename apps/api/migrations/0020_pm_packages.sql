-- TASK-209 (REQ-REG-007, DEC-70, DEC-164, DEC-165): PM packages per vehicle class. A package
-- belongs to one class; a Towed class uses days only (interval_km NULL); the SPK preset is optional
-- (DEC-164 (3)); the code is unique per class regardless of case. vehicle_pm_schedule is created
-- here and written only from TASK-607 and TASK-609 (DEC-164 (2)).

CREATE TABLE pm_packages (                    -- OL
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  version INT NOT NULL DEFAULT 1,
  vehicle_class_id BIGINT NOT NULL REFERENCES vehicle_classes(id) ON DELETE RESTRICT,
  package_code VARCHAR(20) NOT NULL,
  package_name VARCHAR(100) NOT NULL,
  interval_km INT CHECK (interval_km > 0),
  interval_days INT NOT NULL CHECK (interval_days > 0),
  preset_id BIGINT REFERENCES spk_presets(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT true
);
-- §9.5, DEC-164 (4): PM-1 and pm-1 are one code in a class.
CREATE UNIQUE INDEX uq_pm_packages_code ON pm_packages (vehicle_class_id, lower(package_code));

CREATE TABLE pm_tasks (                       -- the ordered task list, replaced whole on Save package
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  package_id BIGINT NOT NULL REFERENCES pm_packages(id) ON DELETE RESTRICT,
  task_description TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0
);

CREATE TABLE vehicle_pm_schedule (            -- state for the km-or-days trigger (§9.5)
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  vehicle_id BIGINT NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  package_id BIGINT NOT NULL REFERENCES pm_packages(id) ON DELETE RESTRICT,
  last_done_odometer INT NOT NULL DEFAULT 0,
  last_done_date DATE NOT NULL,
  next_due_km INT NOT NULL,
  next_due_date DATE NOT NULL,
  UNIQUE (vehicle_id, package_id)
);
