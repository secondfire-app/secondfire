ALTER TABLE koala_organization_memory_links
  ADD COLUMN external_consent text
    CHECK (external_consent IN ('requested', 'granted', 'withdrawn'));

SELECT koala_mark_memory_pending(c.organization_id)
FROM koala_organization_memory_connections c
WHERE c.status = 'active' AND EXISTS (
  SELECT FROM koala_organization_memory_links m
  WHERE m.organization_id = c.organization_id AND m.kind = 'membership'
    AND m.applied_state @> '{"exiting":true}'::jsonb
);
