CREATE POLICY koala_pilot_collections ON collections AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR koala_pilot_insider("spaceId"));
