-- TASK-318 post-merge hardening (DEC-205, DEC-206; forward-only: never edit 0026).
-- Freeze triggers resolve BOTH the old and the new SPK on UPDATE so a Draft/Rejected row cannot
-- be moved into a frozen SPK, and the decision-finality trigger also protects id and created_at.

CREATE OR REPLACE FUNCTION refuse_change_of_frozen_step() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_status spk_status_t;
  new_status spk_status_t;
BEGIN
  IF current_setting('bmi.step_revision', true) = 'on' THEN
    IF TG_OP = 'UPDATE' AND NEW.spk_id IS DISTINCT FROM OLD.spk_id THEN
      RAISE EXCEPTION 'A step can never move to another SPK, even in a revision (DEC-206)';
    END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT status INTO new_status FROM spks WHERE id = NEW.spk_id;
    IF new_status IN ('Draft', 'Rejected') THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'The steps of this SPK are frozen at approval: % is not allowed (DEC-145)', TG_OP;
  END IF;
  IF TG_OP = 'DELETE' THEN
    SELECT status INTO old_status FROM spks WHERE id = OLD.spk_id;
    IF old_status IN ('Draft', 'Rejected') THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'The steps of this SPK are frozen at approval: % is not allowed (DEC-145)', TG_OP;
  END IF;
  SELECT status INTO old_status FROM spks WHERE id = OLD.spk_id;
  SELECT status INTO new_status FROM spks WHERE id = NEW.spk_id;
  IF old_status IN ('Draft', 'Rejected') AND new_status IN ('Draft', 'Rejected') THEN
    RETURN NEW;
  END IF;
  IF NEW.spk_id IS NOT DISTINCT FROM OLD.spk_id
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

CREATE OR REPLACE FUNCTION refuse_change_of_frozen_gateway() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_status spk_status_t;
  new_status spk_status_t;
BEGIN
  IF current_setting('bmi.step_revision', true) = 'on' THEN
    IF TG_OP = 'UPDATE' AND NEW.spk_id IS DISTINCT FROM OLD.spk_id THEN
      RAISE EXCEPTION 'A gateway can never move to another SPK, even in a revision (DEC-206)';
    END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT status INTO new_status FROM spks WHERE id = NEW.spk_id;
    IF new_status IN ('Draft', 'Rejected') THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'The gateways of this SPK are frozen at approval: % is not allowed (DEC-183)', TG_OP;
  END IF;
  IF TG_OP = 'DELETE' THEN
    SELECT status INTO old_status FROM spks WHERE id = OLD.spk_id;
    IF old_status IN ('Draft', 'Rejected') THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'The gateways of this SPK are frozen at approval: % is not allowed (DEC-183)', TG_OP;
  END IF;
  SELECT status INTO old_status FROM spks WHERE id = OLD.spk_id;
  SELECT status INTO new_status FROM spks WHERE id = NEW.spk_id;
  IF old_status IN ('Draft', 'Rejected') AND new_status IN ('Draft', 'Rejected') THEN
    RETURN NEW;
  END IF;
  IF NEW.spk_id IS NOT DISTINCT FROM OLD.spk_id
     AND NEW.kind IS NOT DISTINCT FROM OLD.kind
     AND NEW.split_decider_role IS NOT DISTINCT FROM OLD.split_decider_role
     AND NEW.split_default_branch_key IS NOT DISTINCT FROM OLD.split_default_branch_key THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The gateways of this SPK are frozen at approval: % is not allowed (DEC-183)', TG_OP;
END;
$$;

CREATE OR REPLACE FUNCTION refuse_change_of_frozen_edge() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_status spk_status_t;
  new_status spk_status_t;
BEGIN
  IF current_setting('bmi.step_revision', true) = 'on' THEN
    IF TG_OP = 'UPDATE' AND NEW.spk_id IS DISTINCT FROM OLD.spk_id THEN
      RAISE EXCEPTION 'An edge can never move to another SPK, even in a revision (DEC-206)';
    END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT status INTO new_status FROM spks WHERE id = NEW.spk_id;
    IF new_status IN ('Draft', 'Rejected') THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'The edges of this SPK are frozen at approval: % is not allowed (DEC-183)', TG_OP;
  END IF;
  IF TG_OP = 'DELETE' THEN
    SELECT status INTO old_status FROM spks WHERE id = OLD.spk_id;
    IF old_status IN ('Draft', 'Rejected') THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'The edges of this SPK are frozen at approval: % is not allowed (DEC-183)', TG_OP;
  END IF;
  SELECT status INTO old_status FROM spks WHERE id = OLD.spk_id;
  SELECT status INTO new_status FROM spks WHERE id = NEW.spk_id;
  IF old_status IN ('Draft', 'Rejected') AND new_status IN ('Draft', 'Rejected') THEN
    RETURN NEW;
  END IF;
  IF NEW.spk_id IS NOT DISTINCT FROM OLD.spk_id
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

CREATE OR REPLACE FUNCTION guard_spk_junction_decision_finality() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'spk_junction_decisions is append-only history: DELETE is not allowed (DEC-198)';
  END IF;
  IF TG_OP = 'INSERT' THEN
    RETURN NEW;
  END IF;
  IF OLD.id IS DISTINCT FROM NEW.id
     OR OLD.created_at IS DISTINCT FROM NEW.created_at
     OR OLD.spk_id IS DISTINCT FROM NEW.spk_id
     OR OLD.owner_kind IS DISTINCT FROM NEW.owner_kind
     OR OLD.owner_id IS DISTINCT FROM NEW.owner_id
     OR OLD.decider_role IS DISTINCT FROM NEW.decider_role
     OR OLD.default_branch_key IS DISTINCT FROM NEW.default_branch_key
     OR OLD.condition_snapshot IS DISTINCT FROM NEW.condition_snapshot THEN
    RAISE EXCEPTION 'A split decision snapshot, id, time and configuration are immutable (DEC-198, DEC-206)';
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
