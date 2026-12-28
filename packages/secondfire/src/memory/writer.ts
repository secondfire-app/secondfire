import type { PrismaClient } from "@secondfire/db";
import * as z from "zod";
import { chatContent } from "../chat/content.js";
import { found, textBody, title, uuid } from "../chat/http.js";
import type { PilotActor } from "../data-levels.js";
import { PilotPermissionError } from "../data-levels.js";
import type { OrganizationDocuments } from "./arkbrain-secondfire-memory.js";
import { createSecondfireEntry } from "./arkbrain-secondfire-memory.js";
import type { EntryBody } from "./entries.js";
import { createEntry, memoryTransaction } from "./entries.js";

type Settings = { writer: boolean; keeper: boolean };
type Receipt = { messageId: string; revisionId: string | null };
export const settingsBody = z.object({ writer: z.boolean(), keeper: z.boolean() });
export const writerBody = z.discriminatedUnion("approved", [
  z.object({ messageId: uuid, approved: z.literal(false) }),
  z.object({ messageId: uuid, approved: z.literal(true), title, body: textBody }),
]);

export async function memorySettings(db: Pick<PrismaClient, "$queryRaw">, actor: PilotActor) {
  const [settings] = await db.$queryRaw<Settings[]>`
    SELECT writer, keeper FROM secondfire_pilot_memory_settings WHERE space_id = ${actor.spaceId}
  `;
  return settings ?? { writer: false, keeper: false };
}

export function writeFromMessage(
  prisma: PrismaClient,
  actor: PilotActor,
  input: z.infer<typeof writerBody>,
  remote?: <T>(
    operation: (store: OrganizationDocuments) => Promise<T>,
  ) => Promise<{ value: T } | undefined> | undefined,
) {
  return memoryTransaction(prisma, actor, async (tx) => {
    const [existing] = await tx.$queryRaw<Receipt[]>`
      SELECT message_id AS "messageId", revision_id AS "revisionId"
      FROM secondfire_pilot_memory_receipts WHERE message_id = ${input.messageId}::uuid
        AND author_id = ${actor.userId}
    `;
    if (existing?.revisionId || (existing && (!input.approved || !remote))) return existing;
    if (!(await memorySettings(tx, actor)).writer)
      throw new PilotPermissionError("FORBIDDEN", "Lo scrittore della memoria è spento.");
    const [row] = await tx.$queryRaw<{ chatId: string; body: string }[]>`
      SELECT c.id AS "chatId", m.body
      FROM secondfire_pilot_chat_messages m JOIN secondfire_pilot_chats c ON c.id = m.chat_id
      WHERE m.id = ${input.messageId}::uuid AND m.author_id = ${actor.userId}
        AND c.space_id = ${actor.spaceId} AND NOT c.practice
    `;
    const message = found(row);
    let revisionId: string | null = null;
    if (input.approved) {
      const source = await chatContent(prisma, actor).open(
        "koala_pilot_chat_messages",
        input.messageId,
        message.chatId,
        message.body,
      );
      if (!source.includes(input.body))
        throw new PilotPermissionError("BAD_REQUEST", "Scegli un estratto del tuo messaggio.");
      const entry: EntryBody = { title: input.title, body: input.body };
      const connected = await remote?.((store) =>
        createSecondfireEntry(
          store,
          actor.spaceId,
          { ...entry, kind: "sheet" },
          `koala-writer:${input.messageId}`,
        ),
      );
      if (connected) {
        await tx.$executeRaw`
          INSERT INTO secondfire_pilot_memory_receipts (message_id, space_id, author_id)
          VALUES (${input.messageId}::uuid, ${actor.spaceId}, ${actor.userId}) ON CONFLICT DO NOTHING
        `;
        return { messageId: input.messageId, revisionId: connected.value.revisionId };
      }
      if (existing) return existing;
      revisionId = (await createEntry(prisma, tx, actor, { ...entry, kind: "sheet" })).revisionId;
    }
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_memory_receipts (message_id, space_id, author_id, revision_id)
      VALUES (${input.messageId}::uuid, ${actor.spaceId}, ${actor.userId}, ${revisionId}::uuid)
    `;
    return { messageId: input.messageId, revisionId };
  });
}
