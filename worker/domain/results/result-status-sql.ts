// Shared by the results list and certificate eligibility. The surrounding
// query supplies these per-session aggregate columns.
export const resultStatusSql = `CASE
  WHEN active_stage IS NOT NULL THEN 'SEDANG_MENGERJAKAN'
  WHEN pre_score IS NULL THEN 'BELUM_PRE'
  WHEN final_post_score IS NULL THEN 'BELUM_POST'
  WHEN final_post_score >= passing_score THEN 'LULUS'
  ELSE 'BELUM_LULUS' END`;
