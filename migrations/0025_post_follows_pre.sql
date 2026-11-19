-- Existing test schedules remain independent; only newly selected links follow Pre-Test.
ALTER TABLE training_sessions
  ADD COLUMN post_follows_pre INTEGER NOT NULL DEFAULT 0 CHECK (post_follows_pre IN (0, 1));
