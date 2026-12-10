ALTER TABLE certificates ADD COLUMN content_revision TEXT NOT NULL DEFAULT '';
ALTER TABLE completion_letters ADD COLUMN content_revision TEXT NOT NULL DEFAULT '';
