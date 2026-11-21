-- Koala fork, koala dell'azienda (21/11/2026), decision of the owner: the pill at the top shows
-- the company's koala, with the brand's sunglasses always on and a color the owner or an
-- administrator chooses. One row per space; without a row the koala is turquoise.
-- Additive: a new table and its policies. No row is changed. Forward-only: dropping the table
-- would lose the chosen colors.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_space_looks (
  "spaceId" TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  -- A color of the agents' palette (BOT_COLOR_LIST), checked by the service.
  color TEXT NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  "updatedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Whoever is in a space sees its koala, also from another space (the list of spaces).
CREATE OR REPLACE FUNCTION koala_space_look_readable(target_space TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.space_members m
    WHERE m."spaceId" = target_space
      AND m."userId" = NULLIF(current_setting('app.user_id', true), ''))
$$;

-- Only the owner or a company administrator, in the space they act in, chooses the color.
CREATE OR REPLACE FUNCTION koala_space_look_writable(target_space TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT target_space = NULLIF(current_setting('app.space_id', true), '')
    AND COALESCE(public.koala_company_role(target_space) IN ('owner', 'companyAdmin'), false)
$$;

ALTER TABLE koala_space_looks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_space_look_system ON koala_space_looks;
CREATE POLICY koala_space_look_system ON koala_space_looks USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_space_look_read ON koala_space_looks;
CREATE POLICY koala_space_look_read ON koala_space_looks FOR SELECT
  USING (koala_space_look_readable("spaceId"));
DROP POLICY IF EXISTS koala_space_look_insert ON koala_space_looks;
CREATE POLICY koala_space_look_insert ON koala_space_looks FOR INSERT WITH CHECK (
  koala_space_look_writable("spaceId")
  AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_space_look_update ON koala_space_looks;
CREATE POLICY koala_space_look_update ON koala_space_looks FOR UPDATE
  USING (koala_space_look_writable("spaceId"))
  WITH CHECK (koala_space_look_writable("spaceId")
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));

REVOKE ALL ON FUNCTION koala_space_look_readable(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_space_look_writable(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_space_look_readable(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_space_look_writable(TEXT) TO rakazo_app;
COMMIT;
