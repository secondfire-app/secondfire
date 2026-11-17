-- Koala fork: personal conversations, independent of the agent's unattended conversation.
-- Forward-only: reverting to one thread per bot would discard personal conversations.
BEGIN;
ALTER TABLE threads ADD COLUMN IF NOT EXISTS "isPrimary" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE threads ADD COLUMN IF NOT EXISTS "primaryBotId" TEXT REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS koala_chats (
  "threadId" TEXT PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "botId" TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE,
  -- History keeps its owner attribution after account removal, like Message.authorUserId.
  "ownerUserId" TEXT NOT NULL,
  "ownerName" TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('personal','primary')),
  "isLegacy" BOOLEAN NOT NULL DEFAULT false,
  "creationNonce" TEXT,
  title TEXT NOT NULL DEFAULT '' CHECK (char_length(title)<=160),
  "titleRenamed" BOOLEAN NOT NULL DEFAULT false,
  version INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE ("spaceId","threadId"),
  UNIQUE ("spaceId","ownerUserId","creationNonce")
);
CREATE INDEX IF NOT EXISTS koala_chats_owner_idx ON koala_chats("spaceId","ownerUserId","botId");
CREATE INDEX IF NOT EXISTS koala_chats_bot_idx ON koala_chats("botId","updatedAt" DESC);

CREATE TABLE IF NOT EXISTS koala_chats_shares (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "threadId" TEXT NOT NULL,
  recipient TEXT NOT NULL CHECK (recipient IN ('team','user','everyone')),
  "teamId" TEXT,
  "userId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY ("spaceId","threadId") REFERENCES koala_chats("spaceId","threadId") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("spaceId","teamId") REFERENCES koala_access_teams("spaceId",id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("spaceId","userId") REFERENCES space_members("spaceId","userId") ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK ((recipient='team' AND "teamId" IS NOT NULL AND "userId" IS NULL)
    OR (recipient='user' AND "userId" IS NOT NULL AND "teamId" IS NULL)
    OR (recipient='everyone' AND "teamId" IS NULL AND "userId" IS NULL)),
  UNIQUE NULLS NOT DISTINCT ("threadId",recipient,"teamId","userId")
);
CREATE INDEX IF NOT EXISTS koala_chats_shares_person_idx ON koala_chats_shares("spaceId","userId","threadId");
CREATE INDEX IF NOT EXISTS koala_chats_shares_team_idx ON koala_chats_shares("teamId","threadId");

CREATE TABLE IF NOT EXISTS koala_chats_exits (
  "spaceId" TEXT NOT NULL,
  "threadId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "leftAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  "acknowledgedAt" TIMESTAMP(3),
  PRIMARY KEY ("threadId","userId"),
  FOREIGN KEY ("spaceId","threadId") REFERENCES koala_chats("spaceId","threadId") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("spaceId","userId") REFERENCES space_members("spaceId","userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE IF NOT EXISTS koala_chats_reads (
  "spaceId" TEXT NOT NULL,
  "threadId" TEXT NOT NULL,
  "readerUserId" TEXT NOT NULL,
  "readerName" TEXT NOT NULL,
  "readerRole" TEXT NOT NULL CHECK ("readerRole" IN ('owner','companyAdmin')),
  day DATE NOT NULL,
  "firstOpenedAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY ("threadId","readerUserId",day),
  FOREIGN KEY ("spaceId","threadId") REFERENCES koala_chats("spaceId","threadId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE IF NOT EXISTS koala_chats_changes (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "threadId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "actorName" TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('created','renamed','shared','left')),
  payload JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY ("spaceId","threadId") REFERENCES koala_chats("spaceId","threadId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_chats_changes_thread_idx ON koala_chats_changes("threadId","createdAt");
CREATE TABLE IF NOT EXISTS koala_chats_response_features (
  "threadId" TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "messageId" TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE ON UPDATE CASCADE,
  feature TEXT NOT NULL CHECK (feature IN ('actions','email','files','computer','instructions','memory','activity')),
  PRIMARY KEY ("messageId",feature)
);
CREATE INDEX IF NOT EXISTS koala_chats_response_features_thread_idx ON koala_chats_response_features("threadId",feature);
CREATE TABLE IF NOT EXISTS koala_chats_artifacts (
  "threadId" TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "artifactId" TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "messageId" TEXT REFERENCES messages(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY ("artifactId","threadId")
);
CREATE INDEX IF NOT EXISTS koala_chats_artifacts_thread_idx ON koala_chats_artifacts("threadId","artifactId");
CREATE TABLE IF NOT EXISTS koala_chats_installation (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  "installedAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp()
);

CREATE OR REPLACE FUNCTION koala_chats_primary_link() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  -- Nested Bot.thread.create writes primaryBotId. Existing explicit inserts write botId.
  IF NEW."botId" IS NULL AND NEW."primaryBotId" IS NOT NULL THEN NEW."botId":=NEW."primaryBotId"; END IF;
  NEW."primaryBotId":=CASE WHEN NEW."isPrimary" THEN NEW."botId" ELSE NULL END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_chats_primary_link ON threads;
CREATE TRIGGER koala_chats_primary_link BEFORE INSERT OR UPDATE OF "botId","primaryBotId","isPrimary" ON threads
  FOR EACH ROW EXECUTE FUNCTION koala_chats_primary_link();
COMMIT;
