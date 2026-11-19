import type { KoalaChatFeature, MessageBlock } from "@rakazo/contracts";
import type { Prisma, PrismaClient } from "./database/client.js";
import { runAsSystem, runAsSystemInTransaction } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";

/** Called only after a tool ran successfully or a nonempty context was included in a prompt. */
export async function koalaRecordChatFeatures(
  db: PrismaClient,
  run: { id: string; threadId: string },
  features: KoalaChatFeature[],
) {
  if (!features.length) return;
  await runAsSystem(
    "record the executing run's chat provenance",
    () => db.$executeRaw`
    INSERT INTO koala_chats_run_features ("threadId","runId",feature)
    SELECT r."threadId",r.id,f.feature FROM runs r CROSS JOIN unnest(${features}::text[]) f(feature)
    WHERE r.id=${run.id} AND r."threadId"=${run.threadId} ON CONFLICT DO NOTHING`,
  );
}

export async function koalaBindChatArtifact(
  tx: Prisma.TransactionClient,
  threadId: string,
  artifactId: string,
  messageId?: string,
) {
  await runAsSystemInTransaction(
    tx,
    "bind a verified chat attachment to its conversation",
    () => tx.$executeRaw`
    INSERT INTO koala_chats_artifacts ("threadId","artifactId","messageId")
    SELECT t.id,a.id,${messageId ?? null} FROM threads t JOIN artifacts a ON a."spaceId"=t."spaceId"
    WHERE t.id=${threadId} AND a.id=${artifactId}
    ON CONFLICT ("artifactId","threadId") DO UPDATE SET "messageId"=COALESCE(koala_chats_artifacts."messageId",EXCLUDED."messageId")`,
  );
}

/** Runs in the message transaction: the title, attachment bindings and warning counts commit together. */
export async function koalaRecordChatMessage(
  tx: Prisma.TransactionClient,
  message: { id: string; threadId: string; role: string; runId: string | null },
  blocks: MessageBlock[],
) {
  await runAsSystemInTransaction(
    tx,
    "record metadata for the message just authorized and saved",
    async () => {
      const title = Array.from(
        blocks
          .filter((b) => b.kind === "text")
          .map((b) => b.text)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim(),
      )
        .slice(0, 160)
        .join("");
      let stored = "";
      if (message.role === "user" && title) {
        const [chat] = await tx.$queryRaw<
          Array<{ spaceId: string }>
        >`SELECT "spaceId" FROM koala_chats WHERE "threadId"=${message.threadId} AND NOT "titleRenamed" AND title=''`;
        if (chat)
          stored = await koalaText(tx, "koala_chats", message.threadId, chat.spaceId).seal(
            "title",
            title,
          );
      }
      await tx.$executeRaw`UPDATE koala_chats SET "updatedAt"=clock_timestamp(),
      title=CASE WHEN ${message.role}='user' AND NOT "titleRenamed" AND title='' THEN ${stored} ELSE title END
      WHERE "threadId"=${message.threadId}`;
      if (message.role === "bot" && message.runId) {
        await tx.$executeRaw`INSERT INTO koala_chats_response_features ("threadId","messageId",feature)
        SELECT ${message.threadId},${message.id},feature FROM koala_chats_run_features
        WHERE "runId"=${message.runId} AND "threadId"=${message.threadId} ON CONFLICT DO NOTHING`;
      }
      for (const block of blocks) {
        if ("artifactId" in block && typeof block.artifactId === "string")
          await koalaBindChatArtifact(tx, message.threadId, block.artifactId, message.id);
      }
    },
  );
}
