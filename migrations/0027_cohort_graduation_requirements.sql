CREATE TABLE cohort_required_materials (
  cohort_id TEXT NOT NULL REFERENCES training_cohorts(id) ON DELETE CASCADE,
  material_id TEXT NOT NULL REFERENCES training_materials(id) ON DELETE RESTRICT,
  PRIMARY KEY (cohort_id, material_id)
) STRICT;

-- Capture the current defaults once for existing cohorts.
INSERT INTO cohort_required_materials (cohort_id, material_id)
SELECT cohorts.id, materials.id
FROM training_cohorts cohorts
JOIN training_materials materials ON materials.training_id = cohorts.training_id
WHERE materials.is_active = 1;

-- New cohorts inherit a copy. Later master changes leave this copy intact.
CREATE TRIGGER initialize_cohort_required_materials
AFTER INSERT ON training_cohorts
BEGIN
  INSERT INTO cohort_required_materials (cohort_id, material_id)
  SELECT NEW.id, id FROM training_materials
  WHERE training_id = NEW.training_id AND is_active = 1;
END;
CREATE TRIGGER reset_requirements_on_cohort_training_change
AFTER UPDATE OF training_id ON training_cohorts
WHEN OLD.training_id <> NEW.training_id
BEGIN
  DELETE FROM cohort_required_materials WHERE cohort_id = NEW.id;
  INSERT INTO cohort_required_materials (cohort_id, material_id)
  SELECT NEW.id, id FROM training_materials
  WHERE training_id = NEW.training_id AND is_active = 1;
END;
