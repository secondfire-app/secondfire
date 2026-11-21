import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { runAsSystem, runAsSystemInTransaction } from "./database/row-security.js";
import { IsolationError } from "./database/scope.js";
import type { KoalaAccessScope } from "./koala-access.js";

/** A person mention proposes sharing; it never grants access as a side effect. */
export async function koalaRequireChatCallReaders(
  db: Prisma.TransactionClient,
  scope: KoalaAccessScope,
  threadId: string,
  people: string[],
) {
  if (!people.length) return;
  const denied = await runAsSystemInTransaction(
    db,
    "check mentioned members against current chat sharing",
    () => db.$queryRaw<Array<{ id: string }>>`
    SELECT u.id FROM unnest(${people}::text[]) u(id)
    WHERE EXISTS(SELECT 1 FROM threads t WHERE t.id=${threadId} AND t."spaceId"=${scope.spaceId})
      AND NOT koala_can_read_thread(${threadId},u.id)`,
  );
  if (denied.length)
    throw new ClientError(
      "CONFLICT",
      "Share this chat with the mentioned people before calling them",
    );
}

/** Personal history is executable only for its authenticated sender, never a machine delivery. */
export async function koalaAssertRunChat(
  db: Pick<PrismaClient, "$queryRaw">,
  run: {
    id: string;
    threadId: string;
    userId: string;
    spaceId: string;
  },
) {
  const [row] = await db.$queryRaw<Array<{ allowed: boolean }>>`
    SELECT koala_can_write_thread(t.id,${run.userId}) AND (t."isPrimary" OR EXISTS(
      SELECT 1 FROM runs r JOIN tasks task ON task.id=r."taskId"
      LEFT JOIN messages m ON m.id=r."sourceMessageId"
      WHERE r.id=${run.id} AND r."threadId"=t.id AND r."userId"=${run.userId}
        AND task."threadId"=t.id AND task."userId"=${run.userId}
        AND (m."threadId"=t.id AND m."authorUserId"=${run.userId}
          OR r.trigger IN ('media','purchase','cloud_agent','call_end','skill'))
    )) AS allowed FROM threads t WHERE t.id=${run.threadId} AND t."spaceId"=${run.spaceId}`;
  if (row?.allowed) return;
  if (await koalaJohnnyCaseAnswerRun(db, run)) return;
  throw new IsolationError();
}

/**
 * Koala fork, collaudo 21/11/2026, decision of the direction: Johnny answers a case from a
 * person's private chat through the case, never reading the chat, and his words wake the agent as
 * any message does. That turn runs in the name of the person whose chat it is, so its source is
 * not their own message. Only this one exception: the source is the reply recorded on a case of
 * this very chat, written by who closed the case, and the run, its task and the chat belong to
 * that person, who can still write there. Read as the system because a member does not read cases.
 */
async function koalaJohnnyCaseAnswerRun(
  db: Pick<PrismaClient, "$queryRaw">,
  run: { id: string; threadId: string; userId: string; spaceId: string },
) {
  const [row] = await runAsSystem(
    "koala johnny: a turn woken by an answer to its chat's case",
    () =>
      db.$queryRaw<Array<{ allowed: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM runs r
        JOIN tasks task ON task.id = r."taskId"
        JOIN threads t ON t.id = r."threadId"
        JOIN messages m ON m.id = r."sourceMessageId"
        JOIN koala_support_requests s ON s."replyMessageRef" = m.id
        WHERE r.id = ${run.id} AND r."threadId" = ${run.threadId} AND r."userId" = ${run.userId}
          AND r.trigger = 'user' AND t."spaceId" = ${run.spaceId} AND t."userId" = ${run.userId}
          AND task."threadId" = t.id AND task."userId" = ${run.userId}
          AND m."threadId" = t.id AND m.role = 'user'
          AND s."spaceId" = t."spaceId" AND s."chatThreadId" = t.id AND s.status = 'closed'
          AND s."repliedByUserId" = m."authorUserId"
          AND koala_can_write_thread(t.id, ${run.userId})
      ) AS allowed`,
  );
  return row?.allowed === true;
}

/** Check the sender, including when a service caller carries a system database scope. */
export async function koalaRequireWritableThread(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaAccessScope,
  threadId: string,
) {
  const [row] = await db.$queryRaw<Array<{ visible: boolean; writable: boolean }>>`
    SELECT koala_chats_thread_space(${threadId},${scope.userId})=${scope.spaceId} AS visible,
      koala_can_write_thread(${threadId},${scope.userId}) AS writable`;
  if (!row?.visible) throw new IsolationError();
  if (!row.writable) throw new ClientError("FORBIDDEN", "This chat is read-only");
}

/** Writing messages does not authorize clearing another person's conversation. */
export async function koalaRequireChatClear(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaAccessScope,
  threadId: string,
) {
  await koalaRequireWritableThread(db, scope, threadId);
  const [chat] = await db.$queryRaw<Array<{ allowed: boolean }>>`
    SELECT CASE WHEN kind='primary' THEN koala_company_role(${scope.spaceId},${scope.userId}) IN ('owner','companyAdmin')
      ELSE "ownerUserId"=${scope.userId} END AS allowed FROM koala_chats
    WHERE "threadId"=${threadId} AND "spaceId"=${scope.spaceId}`;
  if (chat && !chat.allowed) throw new ClientError("FORBIDDEN", "You cannot clear this chat");
}

/** Check the whole version family before any stored blob is removed. */
export async function koalaRequireWritableArtifactFamily(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaAccessScope,
  artifactId: string,
) {
  const [row] = await db.$queryRaw<Array<{ allowed: boolean }>>`
    SELECT koala_chats_can_write_artifact_family(a.id) AS allowed FROM artifacts a
    WHERE a.id=${artifactId} AND a."spaceId"=${scope.spaceId}`;
  if (!row) throw new IsolationError();
  if (!row.allowed) throw new ClientError("FORBIDDEN", "This chat is read-only");
}
