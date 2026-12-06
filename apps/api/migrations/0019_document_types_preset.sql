-- TASK-208 (DEC-86, DEC-121, DEC-162 (7), §9.4): a document type may name the SPK preset it drafts
-- from. The reference is moved to each new version of the preset in the transaction that saves it.

ALTER TABLE document_types ADD COLUMN preset_id BIGINT;
ALTER TABLE document_types ADD CONSTRAINT fk_document_types_preset
  FOREIGN KEY (preset_id) REFERENCES spk_presets(id) ON DELETE RESTRICT;
