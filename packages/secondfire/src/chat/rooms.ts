import type { DataLevel } from "../data-levels.js";
import { found } from "../permission-error.js";
import { chatContent } from "./content.js";
import type { ChatActor, ChatDependencies } from "./http.js";

type Room = {
  id: string;
  name: string;
  practice: boolean;
  projectId: string | null;
  teamId: string | null;
};

export async function visibleRoom(prisma: ChatDependencies["prisma"], id: string) {
  const [room] = await prisma.$queryRaw<Room[]>`
    SELECT id, name, practice, project_id AS "projectId", team_id AS "teamId"
    FROM secondfire_pilot_chats WHERE id = ${id}::uuid
  `;
  return found(room);
}

export async function roomMessages(
  prisma: ChatDependencies["prisma"],
  actor: ChatActor,
  chatId: string,
  limit: number,
  messageId?: string,
  reviewSince?: Date,
) {
  const rows = await prisma.$queryRaw<
    {
      id: string;
      body: string;
      author: string;
      authorId: string | null;
      botId: string | null;
      replyTo: string | null;
      createdAt: Date;
      level: DataLevel;
      citations: string[];
    }[]
  >`
    SELECT id, body, author_name AS author, author_id AS "authorId", bot_id AS "botId",
      reply_id AS "replyTo", created_at AS "createdAt", level::text, citations
    FROM secondfire_pilot_chat_messages WHERE chat_id = ${chatId}::uuid
      AND (${messageId ?? null}::uuid IS NULL OR id = ${messageId ?? null}::uuid)
      AND (${reviewSince ?? null}::timestamptz IS NULL OR
        (created_at >= ${reviewSince ?? null}::timestamptz AND level <> 'riservato' AND cardinality(citations) = 0))
    ORDER BY created_at DESC, id DESC LIMIT ${limit}
  `;
  const content = chatContent(prisma, actor);
  return Promise.all(
    rows.reverse().map(async (row) => ({
      ...row,
      body: await content.open("koala_pilot_chat_messages", row.id, chatId, row.body),
    })),
  );
}
