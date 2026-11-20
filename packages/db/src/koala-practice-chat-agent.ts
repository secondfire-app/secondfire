import { randomUUID } from "node:crypto";
import type { PrismaClient } from "./database/client.js";
import { koalaText } from "./encryption/koala-text.js";
import type { KoalaPracticeMessageView } from "./koala-practice-chat.js";
import { getKoalaPracticeChat, getKoalaPracticeMessage } from "./koala-practice-chat.js";
import type { KoalaPracticeScope } from "./koala-practices.js";
import { getKoalaPractice, KoalaPracticeError } from "./koala-practices.js";

/**
 * Koala fork, chat di pratica, blocco B: which agent answers in the chat of a practice, and its
 * answers. The company's practice managers choose it; everybody in the chat sees its name and
 * koala, read past the agent barrier by `koala_practice_chat_agent_card` and by nothing else.
 */
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
type Db = Tx & Pick<PrismaClient, "$transaction">;

export type KoalaPracticeChatAgentCard = {
  name: string;
  color: string | null;
  koalaAppearance: unknown;
};
export const KOALA_PRACTICE_AGENT_ANSWER_MAX = 12_000;

/** The agent of the chat as the chat shows it, or null when none takes part. */
export async function koalaPracticeChatAgentCard(
  db: Tx,
  practiceId: string,
): Promise<KoalaPracticeChatAgentCard | null> {
  const [card] = await db.$queryRaw<KoalaPracticeChatAgentCard[]>`
    SELECT name, color, "koalaAppearance" FROM koala_practice_chat_agent_card(${practiceId})`;
  return card ?? null;
}

/** The agent's id, for the server that runs it: null when none takes part or the chat is hidden. */
export async function koalaPracticeChatAgentId(db: Tx, practiceId: string): Promise<string | null> {
  const [row] = await db.$queryRaw<Array<{ botId: string | null }>>`
    SELECT koala_practice_chat_agent(${practiceId}) AS "botId"`;
  return row?.botId ?? null;
}

async function requireManager(db: Tx, scope: KoalaPracticeScope, practiceId: string) {
  const practice = await getKoalaPractice(db, scope, practiceId);
  if (!practice?.canManage) throw new KoalaPracticeError("NOT_FOUND", "Pratica non trovata");
  return practice;
}

/** The agents a practice manager may put in the chat: those they see, not archived. */
export async function koalaPracticeChatAgentChoices(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
): Promise<Array<{ botId: string; name: string }>> {
  await requireManager(db, scope, practiceId);
  return db.$queryRaw`SELECT id AS "botId", name FROM bots
    WHERE "spaceId" = ${scope.spaceId} AND "archivedAt" IS NULL ORDER BY name, id LIMIT 200`;
}

/** Put an agent in the chat, or take it out with null. The database checks the agent. */
export function setKoalaPracticeChatAgent(
  db: Db,
  scope: KoalaPracticeScope,
  input: { practiceId: string; botId: string | null },
): Promise<KoalaPracticeChatAgentCard | null> {
  return db.$transaction(async (tx) => {
    const practice = await requireManager(tx, scope, input.practiceId);
    if (practice.status !== "open")
      throw new KoalaPracticeError("BAD_REQUEST", "La pratica è archiviata");
    if (input.botId) {
      const [visible] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM bots
        WHERE id = ${input.botId} AND "spaceId" = ${scope.spaceId} AND "archivedAt" IS NULL`;
      if (!visible) throw new KoalaPracticeError("BAD_REQUEST", "Agente non disponibile");
    }
    try {
      await tx.$executeRaw`INSERT INTO koala_practice_chats ("practiceId", "spaceId", "botId", "updatedByUserId")
        VALUES (${input.practiceId}, ${scope.spaceId}, ${input.botId}, ${scope.userId})
        ON CONFLICT ("practiceId") DO UPDATE SET "botId" = EXCLUDED."botId",
          "updatedByUserId" = EXCLUDED."updatedByUserId"`;
    } catch {
      throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
    }
    return koalaPracticeChatAgentCard(tx, input.practiceId);
  });
}

/**
 * The agent's answer to `replyToId`, written with the asker's identity. Its citations must be
 * passages of the same practice that this person reads; any other is dropped.
 */
export function addKoalaPracticeAgentAnswer(
  db: Db,
  scope: KoalaPracticeScope,
  input: {
    practiceId: string;
    replyToId: string;
    agentName: string;
    text: string;
    citations: readonly string[];
  },
): Promise<KoalaPracticeMessageView> {
  const text = input.text.trim().slice(0, KOALA_PRACTICE_AGENT_ANSWER_MAX);
  if (!text) throw new KoalaPracticeError("BAD_REQUEST", "Risposta vuota");
  return db.$transaction(async (tx) => {
    await getKoalaPracticeChat(tx, scope, input.practiceId);
    const asked = [...new Set(input.citations)].slice(0, 20);
    const readable = asked.length
      ? (
          await tx.$queryRaw<{ id: string }[]>`SELECT id FROM koala_source_passages
            WHERE "practiceId" = ${input.practiceId} AND id = ANY(${asked}::text[])`
        ).map((row) => row.id)
      : [];
    const citations = asked.filter((id) => readable.includes(id));
    const id = randomUUID();
    try {
      await tx.$executeRaw`INSERT INTO koala_practice_messages
          (id, "spaceId", "practiceId", kind, "authorUserId", side, text, "replyToId", "agentName", citations)
        VALUES (${id}, ${scope.spaceId}, ${input.practiceId}, 'agent', ${scope.userId}, 'company',
          ${await koalaText(tx, "koala_practice_messages", id, scope.spaceId).seal("text", text)},
          ${input.replyToId}, ${input.agentName.slice(0, 200)}, ${JSON.stringify(citations)}::jsonb)`;
    } catch {
      throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
    }
    const message = await getKoalaPracticeMessage(tx, scope, id);
    if (!message) throw new KoalaPracticeError("NOT_FOUND", "Pratica non trovata");
    return message;
  });
}
