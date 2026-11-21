-- Koala fork, bacheca «Novità» (21/11/2026): the owner asked that every update be told to
-- everyone, people and agents, like a notice board. Additive: three new tables, one function and
-- their policies. No existing row changes; nothing is deleted.
--
-- * koala_news: one board for the whole installation. Every person reads it (and their agents'
--   turns, which run as them). Only the operator writes it: the koala-news.js command runs as the
--   service; Johnny's account (koala_support_people, owner or administrator, its own request)
--   may add and change its own entries. Only the service deletes one.
-- * koala_news_reads: which entries a person opened. Each person sees and writes only their own
--   marks, by their own request (never an agent's turn).
-- * koala_news_people: when the «Novità di oggi» card last showed to a person, so it shows once.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_news (
  id TEXT PRIMARY KEY,
  "key" TEXT NOT NULL UNIQUE,
  "publishedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "howTo" TEXT NOT NULL DEFAULT '',
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  "writtenBy" TEXT NOT NULL,
  "writtenByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT koala_news_writer CHECK ("writtenBy" IN ('operator', 'johnny')),
  CONSTRAINT koala_news_sizes CHECK (
    length("key") BETWEEN 1 AND 120
    AND length(title) BETWEEN 1 AND 120
    AND length(summary) BETWEEN 1 AND 240
    AND length("text") BETWEEN 1 AND 4000
    AND length("howTo") <= 2000
    AND jsonb_typeof(images) = 'array'
    AND jsonb_array_length(images) <= 4
  )
);
CREATE INDEX IF NOT EXISTS koala_news_published ON koala_news ("publishedAt" DESC);

CREATE TABLE IF NOT EXISTS koala_news_reads (
  "userId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "newsId" TEXT NOT NULL REFERENCES koala_news(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "readAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY ("userId", "newsId")
);
CREATE INDEX IF NOT EXISTS koala_news_reads_news ON koala_news_reads ("newsId");

CREATE TABLE IF NOT EXISTS koala_news_people (
  "userId" TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "cardShownAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Johnny's account writing for itself: a person's own request (not an agent's turn), owner or
-- administrator of the company in the app context, and marked as Johnny there.
CREATE OR REPLACE FUNCTION koala_news_johnny_writer() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_practice_person_request()
    AND public.koala_johnny_manager(NULL)
    AND EXISTS (SELECT 1 FROM public.koala_support_people p
      WHERE p."spaceId" = NULLIF(current_setting('app.space_id', true), '')
        AND p."userId" = NULLIF(current_setting('app.user_id', true), ''))
$$;
REVOKE ALL ON FUNCTION koala_news_johnny_writer() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_news_johnny_writer() TO rakazo_app;

ALTER TABLE koala_news ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_news_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_news_people ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS koala_news_system ON koala_news;
CREATE POLICY koala_news_system ON koala_news USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_news_read ON koala_news;
CREATE POLICY koala_news_read ON koala_news FOR SELECT
  USING (NULLIF(current_setting('app.user_id', true), '') IS NOT NULL);
DROP POLICY IF EXISTS koala_news_johnny_insert ON koala_news;
CREATE POLICY koala_news_johnny_insert ON koala_news FOR INSERT
  WITH CHECK (koala_news_johnny_writer() AND "writtenBy" = 'johnny'
    AND "writtenByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_news_johnny_update ON koala_news;
CREATE POLICY koala_news_johnny_update ON koala_news FOR UPDATE
  USING (koala_news_johnny_writer() AND "writtenBy" = 'johnny')
  WITH CHECK (koala_news_johnny_writer() AND "writtenBy" = 'johnny'
    AND "writtenByUserId" = NULLIF(current_setting('app.user_id', true), ''));

DROP POLICY IF EXISTS koala_news_reads_system ON koala_news_reads;
CREATE POLICY koala_news_reads_system ON koala_news_reads USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_news_reads_own ON koala_news_reads;
CREATE POLICY koala_news_reads_own ON koala_news_reads FOR SELECT
  USING ("userId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_news_reads_insert ON koala_news_reads;
CREATE POLICY koala_news_reads_insert ON koala_news_reads FOR INSERT
  WITH CHECK (koala_practice_person_request()
    AND "userId" = NULLIF(current_setting('app.user_id', true), ''));

DROP POLICY IF EXISTS koala_news_people_system ON koala_news_people;
CREATE POLICY koala_news_people_system ON koala_news_people USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_news_people_own ON koala_news_people;
CREATE POLICY koala_news_people_own ON koala_news_people FOR SELECT
  USING ("userId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_news_people_insert ON koala_news_people;
CREATE POLICY koala_news_people_insert ON koala_news_people FOR INSERT
  WITH CHECK (koala_practice_person_request()
    AND "userId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_news_people_update ON koala_news_people;
CREATE POLICY koala_news_people_update ON koala_news_people FOR UPDATE
  USING (koala_practice_person_request()
    AND "userId" = NULLIF(current_setting('app.user_id', true), ''))
  WITH CHECK (koala_practice_person_request()
    AND "userId" = NULLIF(current_setting('app.user_id', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON koala_news TO rakazo_app;
GRANT SELECT, INSERT ON koala_news_reads TO rakazo_app;
GRANT SELECT, INSERT, UPDATE ON koala_news_people TO rakazo_app;

COMMIT;
