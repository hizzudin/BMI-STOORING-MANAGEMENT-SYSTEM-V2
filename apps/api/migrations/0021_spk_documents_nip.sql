-- TASK-212 (REQ-SPKD-003, REQ-SPKD-004, REQ-IAM-002, BR-10, DEC-171, DEC-172): the NIP of an account
-- (the cap identity) and the frozen SPK document snapshot. The PDF columns are the one controlled
-- exception to the append-only rule: they are set together exactly once by the worker.

ALTER TABLE users ADD COLUMN nip VARCHAR(20);
CREATE UNIQUE INDEX uq_users_nip ON users (nip) WHERE nip IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE spk_documents (                  -- AO, except the three PDF columns set once
  id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP,
  spk_id BIGINT NOT NULL UNIQUE REFERENCES spks(id) ON DELETE RESTRICT,
  snapshot JSONB NOT NULL,
  template_version INT NOT NULL CHECK (template_version > 0),
  checksum CHAR(64) NOT NULL,
  frozen_at TIMESTAMP NOT NULL,
  pdf_key VARCHAR(300),
  pdf_sha256 CHAR(64),
  pdf_written_at TIMESTAMP,
  CHECK (
    (pdf_key IS NULL AND pdf_sha256 IS NULL AND pdf_written_at IS NULL)
    OR (pdf_key IS NOT NULL AND pdf_sha256 IS NOT NULL AND pdf_written_at IS NOT NULL)
  )
);

CREATE FUNCTION spk_documents_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'spk_documents is append-only';
  END IF;
  IF NEW.spk_id IS DISTINCT FROM OLD.spk_id
     OR NEW.snapshot IS DISTINCT FROM OLD.snapshot
     OR NEW.template_version IS DISTINCT FROM OLD.template_version
     OR NEW.checksum IS DISTINCT FROM OLD.checksum
     OR NEW.frozen_at IS DISTINCT FROM OLD.frozen_at THEN
    RAISE EXCEPTION 'spk_documents is append-only';
  END IF;
  IF OLD.pdf_key IS NOT NULL
     AND (NEW.pdf_key IS DISTINCT FROM OLD.pdf_key
          OR NEW.pdf_sha256 IS DISTINCT FROM OLD.pdf_sha256
          OR NEW.pdf_written_at IS DISTINCT FROM OLD.pdf_written_at) THEN
    RAISE EXCEPTION 'the PDF of spk_documents is set once';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER spk_documents_guard
BEFORE UPDATE OR DELETE ON spk_documents
FOR EACH ROW EXECUTE FUNCTION spk_documents_guard();

-- DEC-172 [B1] data backfill (I3): module rows seeded before completion sections became v1 stored
-- the empty object; the registry now reads a section, so a legacy row is normalised in place.
UPDATE assignment_modules SET completion_section = '{"rows":[]}'::jsonb
WHERE completion_section = '{}'::jsonb;
