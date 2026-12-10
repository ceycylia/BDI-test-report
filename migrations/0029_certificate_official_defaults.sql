-- Correct the current officials' default spelling and identifiers once.
-- Keep uploaded signatures, signing places, issued snapshots, and other officials.
UPDATE global_certificate_settings
SET signer_name = 'Chairil Almy, S.T., M.Si., Ph.D',
    signer_title = 'KEPALA BALAI DIKLAT INDUSTRI MEDAN',
    signer_nip = '197503212005021001',
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1
  AND (TRIM(signer_name) = '' OR LOWER(TRIM(signer_name)) LIKE 'chairil almy%');

UPDATE certificate_workspace_settings
SET payload = json_set(payload,
    '$.bdi.name', 'Chairil Almy, S.T., M.Si., Ph.D',
    '$.bdi.title', 'KEPALA BALAI DIKLAT INDUSTRI MEDAN',
    '$.bdi.nip', '197503212005021001')
WHERE scope = 'global' AND reference_id = 'officials'
  AND (COALESCE(TRIM(json_extract(payload, '$.bdi.name')), '') = ''
       OR LOWER(TRIM(json_extract(payload, '$.bdi.name'))) LIKE 'chairil almy%');

UPDATE certificate_workspace_settings
SET payload = json_set(payload,
    '$.pusdiklat.name', 'Ronggolawe Sahuri',
    '$.pusdiklat.title', 'KEPALA PUSDIKLAT SUMBER DAYA MANUSIA INDUSTRI',
    '$.pusdiklat.nip', '197110292003121003')
WHERE scope = 'global' AND reference_id = 'officials'
  AND (COALESCE(TRIM(json_extract(payload, '$.pusdiklat.name')), '') = ''
       OR LOWER(TRIM(json_extract(payload, '$.pusdiklat.name'))) LIKE 'ronggolawe sahuri%');
