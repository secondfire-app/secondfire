import type { PrismaClient } from "./database/client.js";

/** Every future chat reference needs an explicit restrictive policy before API or worker starts. */
export async function koalaAssertChatCoverage(db: Pick<PrismaClient, "$queryRaw">) {
  const missing = await db.$queryRaw<Array<{ name: string }>>`
    SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND (
      c.relname IN ('threads','artifacts') OR EXISTS (
        SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND NOT a.attisdropped
          AND (a.attname IN ('threadId','sourceThreadId') OR (c.relname<>'bot_email_messages'
            AND a.attname IN ('messageId','sourceMessageId','threadMessageId','runId')))))
      AND (NOT c.relrowsecurity OR NOT EXISTS (
        SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid AND NOT p.polpermissive AND p.polcmd IN ('*','r')
          AND p.polname IN ('koala_chats_visibility','koala_chats_parent_visibility'))
        OR EXISTS (SELECT 1 FROM (VALUES ('w','koala_chats_update'),('d','koala_chats_delete'),('a','koala_chats_insert')) required(command,name)
          WHERE (c.relname<>'threads' OR required.command<>'a') AND NOT EXISTS (
            SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid AND NOT p.polpermissive
              AND p.polcmd::text=required.command AND p.polname=required.name)))
    ORDER BY c.relname`;
  if (missing.length)
    throw new Error(
      `Koala chat barrier missing for: ${missing.map((row) => row.name).join(", ")}. Add restrictive chat policies before starting.`,
    );
}
