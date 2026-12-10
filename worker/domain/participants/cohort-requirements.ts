import { resultStatusSql } from "../results/result-status-sql";

// Keep the requirements fixed to the cohort and evaluate each required test
// against its own passing score. Missing tests remain incomplete.
export const documentEligibilityCte = `WITH requirement_session_scores AS (
  SELECT profiles.id AS profile_id, requirements.material_id, sessions.id AS session_id,
         sessions.passing_score,
         MAX(CASE WHEN attempts.stage = 'PRE' AND attempts.status = 'SUBMITTED' THEN attempts.score END) AS pre_score,
         MAX(CASE WHEN attempts.stage = 'POST' AND attempts.status = 'SUBMITTED' THEN attempts.score END) AS post_score,
         MAX(CASE WHEN attempts.stage <> 'PRE' AND attempts.status = 'SUBMITTED' THEN attempts.score END) AS final_post_score,
         MAX(CASE WHEN attempts.status = 'IN_PROGRESS' THEN attempts.stage END) AS active_stage
  FROM participant_profiles profiles
  JOIN cohort_required_materials requirements ON requirements.cohort_id = profiles.cohort_id
  JOIN training_materials materials ON materials.id = requirements.material_id AND materials.training_id = profiles.training_id
  LEFT JOIN training_sessions sessions ON sessions.training_id = profiles.training_id AND sessions.material_id = requirements.material_id
    AND EXISTS (SELECT 1 FROM batches assigned WHERE assigned.training_session_id = sessions.id AND assigned.cohort_id = profiles.cohort_id)
  LEFT JOIN batches ON batches.training_session_id = sessions.id AND batches.cohort_id = profiles.cohort_id
  LEFT JOIN participants ON participants.profile_id = profiles.id AND participants.batch_id = batches.id
  LEFT JOIN attempts ON attempts.participant_id = participants.id AND attempts.status <> 'RESET'
  WHERE profiles.is_active = 1
  GROUP BY profiles.id, requirements.material_id, sessions.id
), requirement_material_results AS (
  SELECT profile_id, material_id, MAX(final_post_score) AS final_score, MAX(passing_score) AS passing_score,
         MIN(CASE WHEN ${resultStatusSql} = 'LULUS' THEN 1 ELSE 0 END) AS passed,
         MIN(CASE WHEN post_score IS NOT NULL THEN 1 ELSE 0 END) AS post_completed
  FROM requirement_session_scores
  GROUP BY profile_id, material_id
), scores AS (
  SELECT profile_id, MAX(final_score) AS final_score, MAX(passing_score) AS passing_score,
         COUNT(*) AS required_count, SUM(post_completed) AS completed_count,
         MIN(passed) AS document_eligible
  FROM requirement_material_results
  GROUP BY profile_id
)`;
export const documentEligibilitySql = `COALESCE(scores.document_eligible, 0) = 1`;
export const graduationStatusSql = `CASE
  WHEN COALESCE(scores.required_count, 0) = 0 THEN 'REQUIREMENTS_UNCONFIGURED'
  WHEN ${documentEligibilitySql} THEN 'LULUS'
  ELSE 'BELUM_LULUS' END`;
