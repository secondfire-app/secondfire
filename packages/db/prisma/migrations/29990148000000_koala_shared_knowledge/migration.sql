-- A confirmed extract is an independent publication. Reading it never grants source-chat access.
BEGIN;
CREATE TABLE koala_shared_knowledge (
 id text PRIMARY KEY, "spaceId" text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
 "teamId" text, "authorId" text NOT NULL, kind text NOT NULL CHECK(kind IN ('extract','teaching')),
 topic text NOT NULL, "topicKey" text NOT NULL, level text NOT NULL CHECK(level IN ('pubblico','privato','riservato')),
 revision integer NOT NULL DEFAULT 1, "withdrawnAt" timestamptz, "updatedAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY ("spaceId","teamId") REFERENCES koala_agent_teams("spaceId",id) ON DELETE CASCADE
);
CREATE INDEX koala_shared_topic ON koala_shared_knowledge("spaceId","teamId","topicKey","updatedAt" DESC);
CREATE TABLE koala_shared_versions (
 id text PRIMARY KEY,"entryId" text NOT NULL REFERENCES koala_shared_knowledge(id) ON DELETE CASCADE,
 revision integer NOT NULL,body text NOT NULL,editor text NOT NULL,event text NOT NULL CHECK(event IN ('shared','corrected','withdrawn')),
 "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE("entryId",revision)
);
CREATE TABLE koala_shared_attachments (
 id text PRIMARY KEY,"entryId" text NOT NULL REFERENCES koala_shared_knowledge(id) ON DELETE CASCADE,
 name text NOT NULL, "mimeType" text NOT NULL,bytes integer NOT NULL CHECK(bytes>=0),content text NOT NULL
);
ALTER TABLE koala_shared_knowledge ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_shared_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_shared_attachments ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_shared_system ON koala_shared_knowledge USING ((SELECT app_rls_bypass()));
CREATE POLICY koala_shared_version_system ON koala_shared_versions USING ((SELECT app_rls_bypass()));
CREATE POLICY koala_shared_attachment_system ON koala_shared_attachments USING ((SELECT app_rls_bypass()));
GRANT SELECT,INSERT,UPDATE ON koala_shared_knowledge TO rakazo_app;
GRANT SELECT,INSERT ON koala_shared_versions,koala_shared_attachments TO rakazo_app;
COMMIT;
