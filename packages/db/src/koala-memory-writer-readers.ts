import type { Prisma, PrismaClient } from "./database/client.js";
import { koalaUseMetadata } from "./koala-use-metadata.js";

/**
 * Koala fork, scrittore unico della memoria, fase 1 (24/11/2026): who reads a chat, computed on
 * the database. It is the only source the writer has to decide where a fact may land: it never
 * widens a barrier, it asks the functions the barriers themselves use.
 *
 * A chat of Koala or an agent's activity chat is read by who has its whole history
 * (`koala_use_full_threads`); any other conversation by who may see it (`koala_can_see_thread`).
 * It is the same measure as `koalaUseNarrowAudience`. Server code only: like the other origin
 * helpers it reads as the system, so its answer must never be handed to a person as it is.
 */
export type KoalaWriterChat = {
  threadId: string;
  spaceId: string;
  /** The agent the chat belongs to; null for a group. */
  botId: string | null;
  /** `attivita`: the agent's activity chat; `chat`: a chat of Koala; `altra`: any other thread. */
  kind: "attivita" | "chat" | "altra";
  /** Members of the space who read the chat in full. With none the writer has nothing to do. */
  readers: string[];
  /** Internal members of the space who read the company's memory. */
  members: string[];
  /** Members who see the chat's agent, and so receive its notes. Empty for a group. */
  agentReaders: string[];
};

type Database = Pick<PrismaClient, "$queryRaw"> | Pick<Prisma.TransactionClient, "$queryRaw">;

export async function koalaWriterChat(
  db: Database,
  input: { spaceId: string; threadId: string },
): Promise<KoalaWriterChat | null> {
  const rows = await koalaUseMetadata(
    db,
    () => db.$queryRaw<
      Array<{
        botId: string | null;
        kind: KoalaWriterChat["kind"];
        userId: string;
        internal: boolean;
        reads: boolean;
        agent: boolean;
      }>
    >`
    WITH chat AS (
      SELECT t.id,t."spaceId",t."botId",
        (t."isPrimary" OR c."threadId" IS NOT NULL) AS managed,
        CASE WHEN t."isPrimary" THEN 'attivita' WHEN c."threadId" IS NOT NULL THEN 'chat' ELSE 'altra' END AS kind
      FROM threads t LEFT JOIN koala_chats c ON c."threadId"=t.id
      WHERE t.id=${input.threadId} AND t."spaceId"=${input.spaceId}
    ) SELECT c."botId",c.kind,m."userId",koala_levels_internal_member(c."spaceId",m."userId") AS internal,
        CASE WHEN c.managed THEN c.id IN (SELECT koala_use_full_threads(m."userId"))
          ELSE koala_can_see_thread(c.id,m."userId") END AS reads,
        c."botId" IS NOT NULL AND EXISTS (
          SELECT 1 FROM koala_effective_bot_access_rows(m."userId",ARRAY[c."botId"],false) a
          WHERE a.access->>'level'<>'hidden') AS agent
      FROM chat c JOIN space_members m ON m."spaceId"=c."spaceId"
      ORDER BY m."userId"`,
  );
  const first = rows[0];
  if (!first) return null;
  return {
    threadId: input.threadId,
    spaceId: input.spaceId,
    botId: first.botId,
    kind: first.kind,
    readers: rows.filter((row) => row.reads).map((row) => row.userId),
    members: rows.filter((row) => row.internal).map((row) => row.userId),
    agentReaders: rows.filter((row) => row.agent && row.internal).map((row) => row.userId),
  };
}
