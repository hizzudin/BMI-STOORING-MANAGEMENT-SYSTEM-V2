-- TASK-318 (DEC-183, DEC-198): the DAG workflow graph of an SPK. Migration 0025 already created
-- every enum of §9.1 (workflow_node_kind_t, next_unlock_t, junction_mode_t, junction_kind_t,
-- gateway_status_t, junction_decision_source_t) and is not touched here.
--
-- Order matters: create the schema, backfill existing plans into linear chains, then install the
-- final freeze/finality/append-only triggers. Installing the freeze triggers before the backfill
-- would refuse the edge of an in-flight SPK.

ALTER TABLE assignment_modules
  ADD COLUMN condition_fields JSONB NOT NULL DEFAULT '[]'
    CONSTRAINT ck_assignment_modules_condition_fields CHECK (jsonb_typeof(condition_fields) = 'array');

ALTER TABLE spk_assignments
  ADD COLUMN title VARCHAR(150),
  ADD COLUMN instructions TEXT,
  ADD COLUMN next_unlock next_unlock_t NOT NULL DEFAULT 'On_Submit',
  ADD COLUMN join_mode junction_mode_t NOT NULL DEFAULT 'AND',
  ADD COLUMN split_mode junction_mode_t NOT NULL DEFAULT 'AND',
  ADD COLUMN split_decider_role role_t,
  ADD COLUMN split_default_branch_key VARCHAR(40),
  ADD CONSTRAINT ck_spk_assignments_split_config
    CHECK ((split_decider_role IS NULL AND split_default_branch_key IS NULL) OR split_mode IN ('XOR','OR'));

CREATE TABLE spk_gateways (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  spk_id BIGINT NOT NULL REFERENCES spks(id) ON DELETE RESTRICT,
  kind junction_kind_t NOT NULL,
  status gateway_status_t NOT NULL DEFAULT 'Locked',
  split_decider_role role_t,
  split_default_branch_key VARCHAR(40),
  CONSTRAINT ck_spk_gateways_split_config
    CHECK (kind IN ('Xor_Split','Or_Split') OR (split_decider_role IS NULL AND split_default_branch_key IS NULL))
);
CREATE INDEX ix_spk_gateways_spk ON spk_gateways (spk_id);

CREATE TABLE spk_workflow_edges (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  spk_id BIGINT NOT NULL REFERENCES spks(id) ON DELETE RESTRICT,
  from_kind workflow_node_kind_t NOT NULL,
  from_id BIGINT NOT NULL,
  to_kind workflow_node_kind_t NOT NULL,
  to_id BIGINT NOT NULL,
  branch_key VARCHAR(40),
  condition JSONB CONSTRAINT ck_spk_workflow_edges_condition
    CHECK (condition IS NULL OR jsonb_typeof(condition) = 'object'),
  is_default BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN,
  condition_result BOOLEAN,
  CONSTRAINT ck_spk_workflow_edges_no_self CHECK (from_kind <> to_kind OR from_id <> to_id),
  CONSTRAINT ck_spk_workflow_edges_branch_key CHECK (branch_key IS NULL OR length(branch_key) > 0),
  CONSTRAINT ck_spk_workflow_edges_default_key CHECK (NOT is_default OR branch_key IS NOT NULL)
);
CREATE UNIQUE INDEX uq_spk_workflow_edges_pair
  ON spk_workflow_edges (from_kind, from_id, to_kind, to_id);
CREATE UNIQUE INDEX uq_spk_workflow_edges_branch
  ON spk_workflow_edges (from_kind, from_id, branch_key) WHERE branch_key IS NOT NULL;
CREATE INDEX ix_spk_workflow_edges_spk ON spk_workflow_edges (spk_id);
CREATE INDEX ix_spk_workflow_edges_from ON spk_workflow_edges (from_kind, from_id);
CREATE INDEX ix_spk_workflow_edges_to ON spk_workflow_edges (to_kind, to_id);

CREATE TABLE spk_junction_decisions (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  spk_id BIGINT NOT NULL REFERENCES spks(id) ON DELETE RESTRICT,
  owner_kind workflow_node_kind_t NOT NULL,
  owner_id BIGINT NOT NULL,
  decider_role role_t NOT NULL,
  default_branch_key VARCHAR(40),
  decided_by BIGINT REFERENCES users(id) ON DELETE RESTRICT,
  decided_at TIMESTAMP,
  decision_source junction_decision_source_t,
  condition_snapshot JSONB NOT NULL
    CONSTRAINT ck_spk_junction_decisions_snapshot CHECK (jsonb_typeof(condition_snapshot) = 'object'),
  active_branch_keys text[],
  superseded_at TIMESTAMP,
  CONSTRAINT ck_spk_junction_decisions_decided_at
    CHECK ((decision_source IS NULL) = (decided_at IS NULL)),
  CONSTRAINT ck_spk_junction_decisions_active_keys
    CHECK ((decision_source IS NULL) = (active_branch_keys IS NULL)),
  CONSTRAINT ck_spk_junction_decisions_decider
    CHECK ((decided_by IS NOT NULL) = coalesce(decision_source IN ('Manual','Default'), false)),
  CONSTRAINT ck_spk_junction_decisions_superseded_source
    CHECK (superseded_at IS NULL OR decision_source IS NULL),
  CONSTRAINT ck_spk_junction_decisions_superseded_fields
    CHECK (superseded_at IS NULL OR (decision_source IS NULL AND decided_at IS NULL AND active_branch_keys IS NULL))
);
CREATE UNIQUE INDEX uq_spk_junction_decisions_owner
  ON spk_junction_decisions (spk_id, owner_kind, owner_id) WHERE superseded_at IS NULL;
CREATE INDEX ix_spk_junction_decisions_spk ON spk_junction_decisions (spk_id);
CREATE INDEX ix_spk_junction_decisions_owner ON spk_junction_decisions (owner_kind, owner_id);

CREATE TABLE spk_workflow_events (
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  spk_id BIGINT NOT NULL REFERENCES spks(id) ON DELETE RESTRICT,
  event VARCHAR(40) NOT NULL,
  node_kind workflow_node_kind_t NOT NULL,
  node_id BIGINT NOT NULL,
  edge_id BIGINT,
  decision_id BIGINT,
  outcome VARCHAR(16),
  detail JSONB NOT NULL DEFAULT '{}' CONSTRAINT ck_spk_workflow_events_detail
    CHECK (jsonb_typeof(detail) = 'object'),
  actor_id BIGINT REFERENCES users(id) ON DELETE RESTRICT,
  at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX ix_spk_workflow_events_spk ON spk_workflow_events (spk_id, at);
CREATE INDEX ix_spk_workflow_events_node ON spk_workflow_events (node_kind, node_id);
CREATE INDEX ix_spk_workflow_events_decision ON spk_workflow_events (decision_id)
  WHERE decision_id IS NOT NULL;

-- Backfill: every existing plan becomes an explicit linear chain in its saved sequence order.
-- Active is true only when the target already opened; a Locked target keeps it NULL.
WITH chain AS (
  SELECT
    spk_id,
    id,
    opened_at,
    LAG(id) OVER (PARTITION BY spk_id ORDER BY sequence_no) AS previous_id
  FROM spk_assignments
)
INSERT INTO spk_workflow_edges
  (spk_id, from_kind, from_id, to_kind, to_id, branch_key, condition, is_default, active, condition_result)
SELECT
  spk_id,
  'Step',
  previous_id,
  'Step',
  id,
  NULL,
  NULL,
  false,
  CASE WHEN opened_at IS NOT NULL THEN true ELSE NULL END,
  NULL
FROM chain
WHERE previous_id IS NOT NULL;

-- The step freeze from 0015 now also protects the plan-time workflow settings.
CREATE OR REPLACE FUNCTION refuse_change_of_frozen_step() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  spk_status spk_status_t;
BEGIN
  IF current_setting('bmi.step_revision', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  SELECT status INTO spk_status FROM spks
    WHERE id = CASE WHEN TG_OP = 'INSERT' THEN NEW.spk_id ELSE OLD.spk_id END;
  IF spk_status IN ('Draft', 'Rejected') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.spk_id IS NOT DISTINCT FROM OLD.spk_id
     AND NEW.sequence_no IS NOT DISTINCT FROM OLD.sequence_no
     AND NEW.module IS NOT DISTINCT FROM OLD.module
     AND NEW.step_config IS NOT DISTINCT FROM OLD.step_config
     AND NEW.is_optional IS NOT DISTINCT FROM OLD.is_optional
     AND NEW.executor_roles IS NOT DISTINCT FROM OLD.executor_roles
     AND NEW.verifier_role IS NOT DISTINCT FROM OLD.verifier_role
     AND NEW.title IS NOT DISTINCT FROM OLD.title
     AND NEW.instructions IS NOT DISTINCT FROM OLD.instructions
     AND NEW.next_unlock IS NOT DISTINCT FROM OLD.next_unlock
     AND NEW.join_mode IS NOT DISTINCT FROM OLD.join_mode
     AND NEW.split_mode IS NOT DISTINCT FROM OLD.split_mode
     AND NEW.split_decider_role IS NOT DISTINCT FROM OLD.split_decider_role
     AND NEW.split_default_branch_key IS NOT DISTINCT FROM OLD.split_default_branch_key THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The steps of this SPK are frozen at approval: % is not allowed (DEC-145)', TG_OP;
END;
$$;

CREATE FUNCTION refuse_change_of_frozen_gateway() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  spk_status spk_status_t;
BEGIN
  IF current_setting('bmi.step_revision', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  SELECT status INTO spk_status FROM spks
    WHERE id = CASE WHEN TG_OP = 'INSERT' THEN NEW.spk_id ELSE OLD.spk_id END;
  IF spk_status IN ('Draft', 'Rejected') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.spk_id IS NOT DISTINCT FROM OLD.spk_id
     AND NEW.kind IS NOT DISTINCT FROM OLD.kind
     AND NEW.split_decider_role IS NOT DISTINCT FROM OLD.split_decider_role
     AND NEW.split_default_branch_key IS NOT DISTINCT FROM OLD.split_default_branch_key THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The gateways of this SPK are frozen at approval: % is not allowed (DEC-183)', TG_OP;
END;
$$;

CREATE FUNCTION refuse_change_of_frozen_edge() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  spk_status spk_status_t;
BEGIN
  IF current_setting('bmi.step_revision', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  SELECT status INTO spk_status FROM spks
    WHERE id = CASE WHEN TG_OP = 'INSERT' THEN NEW.spk_id ELSE OLD.spk_id END;
  IF spk_status IN ('Draft', 'Rejected') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.spk_id IS NOT DISTINCT FROM OLD.spk_id
     AND NEW.from_kind IS NOT DISTINCT FROM OLD.from_kind
     AND NEW.from_id IS NOT DISTINCT FROM OLD.from_id
     AND NEW.to_kind IS NOT DISTINCT FROM OLD.to_kind
     AND NEW.to_id IS NOT DISTINCT FROM OLD.to_id
     AND NEW.branch_key IS NOT DISTINCT FROM OLD.branch_key
     AND NEW.condition IS NOT DISTINCT FROM OLD.condition
     AND NEW.is_default IS NOT DISTINCT FROM OLD.is_default THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The edges of this SPK are frozen at approval: % is not allowed (DEC-183)', TG_OP;
END;
$$;

CREATE FUNCTION guard_spk_junction_decision_finality() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'spk_junction_decisions is append-only history: DELETE is not allowed (DEC-198)';
  END IF;
  IF TG_OP = 'INSERT' THEN
    RETURN NEW;
  END IF;
  IF OLD.spk_id IS DISTINCT FROM NEW.spk_id
     OR OLD.owner_kind IS DISTINCT FROM NEW.owner_kind
     OR OLD.owner_id IS DISTINCT FROM NEW.owner_id
     OR OLD.decider_role IS DISTINCT FROM NEW.decider_role
     OR OLD.default_branch_key IS DISTINCT FROM NEW.default_branch_key
     OR OLD.condition_snapshot IS DISTINCT FROM NEW.condition_snapshot THEN
    RAISE EXCEPTION 'A split decision snapshot and configuration are immutable (DEC-198)';
  END IF;
  IF OLD.decision_source IS NOT NULL OR OLD.superseded_at IS NOT NULL THEN
    RAISE EXCEPTION 'A closed split decision or superseded evaluation is final (DEC-198)';
  END IF;
  IF NEW.decision_source IS NOT NULL AND NEW.superseded_at IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.decision_source IS NULL AND NEW.superseded_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A live open split may only be decided once or superseded once (DEC-198)';
END;
$$;

CREATE TRIGGER spk_gateways_frozen BEFORE INSERT OR UPDATE OR DELETE ON spk_gateways
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_frozen_gateway();
CREATE TRIGGER spk_workflow_edges_frozen BEFORE INSERT OR UPDATE OR DELETE ON spk_workflow_edges
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_frozen_edge();
CREATE TRIGGER spk_junction_decisions_final BEFORE UPDATE OR DELETE ON spk_junction_decisions
  FOR EACH ROW EXECUTE FUNCTION guard_spk_junction_decision_finality();
CREATE TRIGGER spk_workflow_events_append_only BEFORE UPDATE OR DELETE ON spk_workflow_events
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_append_only();
