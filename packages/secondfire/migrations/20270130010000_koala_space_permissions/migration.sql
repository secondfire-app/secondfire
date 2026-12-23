BEGIN;

CREATE OR REPLACE FUNCTION koala_pilot_member_role(space text, person text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE
    WHEN m.role = 'guest' THEN 'guest'
    WHEN 'owner' = ANY(regexp_split_to_array(btrim(sm.role), '[[:space:]]*,[[:space:]]*')) THEN 'owner'
    WHEN 'admin' = ANY(regexp_split_to_array(btrim(m.role), '[[:space:]]*,[[:space:]]*'))
      AND NOT ('owner' = ANY(regexp_split_to_array(btrim(m.role), '[[:space:]]*,[[:space:]]*'))) THEN 'admin'
    ELSE 'member'
  END
  FROM public.spaces s
  JOIN public.space_members sm ON sm."spaceId" = s.id
  JOIN public.member m ON m."organizationId" = s."organizationId" AND m."userId" = sm."userId"
  JOIN public."user" u ON u.id = sm."userId"
  WHERE s.id = space AND u.id = person
    AND s."deletingAt" IS NULL AND (to_jsonb(s)->>'pausedAt') IS NULL
    AND u."deactivatedAt" IS NULL AND (m.role <> 'guest' OR NOT s."isDefault")
$$;

CREATE OR REPLACE FUNCTION koala_pilot_manages(space text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(space = public.koala_pilot_actor_space()
    AND public.koala_pilot_member_role(space, public.koala_pilot_actor_user()) IN ('owner', 'admin'), false)
$$;

CREATE FUNCTION koala_pilot_space_visible(space text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(space = public.koala_pilot_actor_space()
    AND public.koala_pilot_member_role(space, public.koala_pilot_actor_user()) IS NOT NULL, false)
$$;

REVOKE ALL ON FUNCTION koala_pilot_space_visible(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_pilot_space_visible(text) TO rakazo_app;

CREATE FUNCTION koala_pilot_refuse_guest_promotion() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.role = 'guest' AND regexp_split_to_array(btrim(NEW.role), '[[:space:]]*,[[:space:]]*')
    && ARRAY['owner', 'admin'] THEN
    RAISE insufficient_privilege USING MESSAGE = 'An invited guest cannot become an administrator';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER koala_pilot_refuse_guest_promotion
BEFORE UPDATE OF role ON member
FOR EACH ROW EXECUTE FUNCTION koala_pilot_refuse_guest_promotion();

CREATE POLICY koala_pilot_bots ON bots AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR koala_pilot_space_visible("spaceId"));
CREATE POLICY koala_pilot_threads ON threads AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR koala_pilot_space_visible("spaceId"));
CREATE POLICY koala_pilot_messages ON messages AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR EXISTS (SELECT 1 FROM threads WHERE id = "threadId"));
CREATE POLICY koala_pilot_artifacts ON artifacts AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR koala_pilot_space_visible("spaceId"));
CREATE POLICY koala_pilot_tasks ON tasks AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR EXISTS (SELECT 1 FROM threads WHERE id = "threadId"));
CREATE POLICY koala_pilot_runs ON runs AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR EXISTS (SELECT 1 FROM threads WHERE id = "threadId"));
CREATE POLICY koala_pilot_events ON events AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR EXISTS (SELECT 1 FROM threads WHERE id = "threadId"));
CREATE POLICY koala_pilot_thread_reads ON thread_reads AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR EXISTS (SELECT 1 FROM threads WHERE id = "threadId"));

ALTER TABLE attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_pilot_attempts ON attempts
  USING ((SELECT app_rls_bypass()) OR EXISTS (SELECT 1 FROM runs WHERE id = "runId"));

COMMIT;
