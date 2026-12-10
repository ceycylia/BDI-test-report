CREATE TABLE certificate_workspace_settings (
  scope TEXT NOT NULL CHECK(scope IN ('training','cohort','global')),
  reference_id TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  PRIMARY KEY(scope, reference_id)
) STRICT;
CREATE TABLE certificate_issue_snapshots (
  certificate_id TEXT PRIMARY KEY REFERENCES certificates(id) ON DELETE CASCADE,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE TABLE certificate_material_translations (
  material_id TEXT PRIMARY KEY REFERENCES training_materials(id) ON DELETE CASCADE,
  english_name TEXT NOT NULL DEFAULT ''
) STRICT;

ALTER TABLE completion_letters ADD COLUMN pdf_key TEXT;
