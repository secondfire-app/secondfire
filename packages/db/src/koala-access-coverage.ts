import type { PrismaClient } from "./database/client.js";
import { koalaAssertChatCoverage } from "./koala-chats-coverage.js";

/** API and worker call this before listening or consuming jobs. New upstream tables fail closed. */
export async function koalaAssertAccessCoverage(db: Pick<PrismaClient, "$queryRaw">) {
  const missing = await db.$queryRaw<Array<{ name: string }>>`
    SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND (
      c.relname IN ('bots','chat_groups','memory_revisions','attempts','page_versions',
        'messaging_channel_members','external_messages','agent_connections')
      OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND NOT a.attisdropped
        AND a.attname IN ('botId','threadId','helperBotId','assigneeBotId','createdByBotId','authorBotId'))
    ) AND (NOT c.relrowsecurity OR NOT EXISTS (
      SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid AND p.polname='koala_access_visibility'
        AND NOT p.polpermissive AND p.polcmd='*'
    )) ORDER BY c.relname`;
  if (missing.length)
    throw new Error(
      `Koala access barrier missing for: ${missing.map((row) => row.name).join(", ")}. Add the restrictive policies and run pnpm db:migrate before starting.`,
    );
  await koalaAssertChatCoverage(db);
}
