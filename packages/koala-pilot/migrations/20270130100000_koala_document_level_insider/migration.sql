ALTER POLICY koala_document_level_change ON koala_document_levels
  USING (EXISTS (
    SELECT 1 FROM artifacts a WHERE a.id = artifact_id
      AND koala_pilot_insider(a."spaceId")
      AND (a."userId" = koala_pilot_actor_user() OR koala_pilot_manages(a."spaceId"))
  ));
