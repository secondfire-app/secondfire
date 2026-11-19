-- Koala fork, memoria fase 3, blocco A: the words of practice memory, for the search chain.
-- Rows in plaintext are found by PostgreSQL text search with the Italian dictionary (indexes on
-- expressions, below). Rows sealed with the company key cannot be read by the database: their
-- roots are kept as a blind index in koala_memory_search_terms, keyed HMACs made by the server
-- with a search key derived from the space's own key. Additive: one new table, its trigger and
-- policies, and three indexes. No existing row is changed; rows already sealed get their words
-- from the maintenance command (`content-encryption index-koala-memory`), run by whoever runs
-- the installation.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_memory_search_terms (
  kind TEXT NOT NULL CHECK (kind IN ('fact', 'passage', 'episode')),
  "itemId" TEXT NOT NULL,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "practiceId" TEXT NOT NULL,
  -- The space key whose search key made the tokens; a query computes one list per key.
  "keyId" TEXT NOT NULL CHECK (char_length("keyId") BETWEEN 1 AND 200),
  tokens INTEGER[] NOT NULL CHECK (cardinality(tokens) <= 4000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (kind, "itemId"),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_memory_search_terms_tokens_idx ON koala_memory_search_terms USING GIN (tokens);
CREATE INDEX IF NOT EXISTS koala_memory_search_terms_practice_idx ON koala_memory_search_terms("practiceId", kind);

-- The words belong to a row of the same company and practice; only the tokens may be redone.
CREATE OR REPLACE FUNCTION koala_memory_search_terms_owner() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  owned BOOLEAN;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.kind, NEW."itemId", NEW."spaceId", NEW."practiceId")
      IS DISTINCT FROM (OLD.kind, OLD."itemId", OLD."spaceId", OLD."practiceId") THEN
    RAISE EXCEPTION 'koala memory search: owner columns are fixed' USING ERRCODE = '23514';
  END IF;
  owned := CASE NEW.kind
    WHEN 'fact' THEN EXISTS (SELECT 1 FROM public.koala_memory_facts f
      WHERE f.id = NEW."itemId" AND f."spaceId" = NEW."spaceId" AND f."practiceId" = NEW."practiceId")
    WHEN 'passage' THEN EXISTS (SELECT 1 FROM public.koala_source_passages p
      WHERE p.id = NEW."itemId" AND p."spaceId" = NEW."spaceId" AND p."practiceId" = NEW."practiceId")
    WHEN 'episode' THEN EXISTS (SELECT 1 FROM public.koala_memory_episodes e
      WHERE e.id = NEW."itemId" AND e."spaceId" = NEW."spaceId" AND e."practiceId" = NEW."practiceId")
    ELSE false END;
  IF NOT owned THEN
    RAISE EXCEPTION 'koala memory search: words of a row outside this practice' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_memory_search_terms_owner ON koala_memory_search_terms;
CREATE TRIGGER koala_memory_search_terms_owner BEFORE INSERT OR UPDATE ON koala_memory_search_terms
  FOR EACH ROW EXECUTE FUNCTION koala_memory_search_terms_owner();

-- Whoever cannot see the row cannot see its words: the policy asks the row's own table, under
-- the caller's own barriers (practice, agent, chat).
ALTER TABLE koala_memory_search_terms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_practice_system ON koala_memory_search_terms;
CREATE POLICY koala_practice_system ON koala_memory_search_terms USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_practice_read ON koala_memory_search_terms;
CREATE POLICY koala_practice_read ON koala_memory_search_terms FOR SELECT USING (
  koala_memory_readable("spaceId", "practiceId") AND CASE kind
    WHEN 'fact' THEN EXISTS (SELECT 1 FROM koala_memory_facts f WHERE f.id = "itemId")
    WHEN 'passage' THEN EXISTS (SELECT 1 FROM koala_source_passages p WHERE p.id = "itemId")
    WHEN 'episode' THEN EXISTS (SELECT 1 FROM koala_memory_episodes e WHERE e.id = "itemId")
    ELSE false END);
DROP POLICY IF EXISTS koala_practice_insert ON koala_memory_search_terms;
CREATE POLICY koala_practice_insert ON koala_memory_search_terms FOR INSERT WITH CHECK (
  koala_memory_can_contribute("spaceId", "practiceId") AND CASE kind
    WHEN 'fact' THEN EXISTS (SELECT 1 FROM koala_memory_facts f WHERE f.id = "itemId")
    WHEN 'passage' THEN EXISTS (SELECT 1 FROM koala_source_passages p WHERE p.id = "itemId")
    WHEN 'episode' THEN EXISTS (SELECT 1 FROM koala_memory_episodes e WHERE e.id = "itemId")
    ELSE false END);

-- Plaintext rows: PostgreSQL text search with the Italian dictionary. A sealed value indexes as
-- meaningless tokens and is found through the blind index instead.
CREATE INDEX IF NOT EXISTS koala_source_passages_words_idx ON koala_source_passages
  USING GIN (to_tsvector('italian'::regconfig, text));
CREATE INDEX IF NOT EXISTS koala_memory_facts_words_idx ON koala_memory_facts
  USING GIN (to_tsvector('italian'::regconfig, translate(subject, '._-', '   ') || ' ' || statement || ' ' || COALESCE(value, '')));
CREATE INDEX IF NOT EXISTS koala_memory_episodes_words_idx ON koala_memory_episodes
  USING GIN (to_tsvector('italian'::regconfig, title || ' ' || summary));

REVOKE ALL ON FUNCTION koala_memory_search_terms_owner() FROM PUBLIC;
COMMIT;
