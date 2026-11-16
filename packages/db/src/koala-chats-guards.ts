import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./client.js";
import type { KoalaAccessScope } from "./koala-access.js";
import { runAsSystemInTransaction } from "./row-security.js";
import { IsolationError } from "./scope.js";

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
      SELECT 1 FROM runs r JOIN messages m ON m.id=r."sourceMessageId"
      WHERE r.id=${run.id} AND r."threadId"=t.id AND m."threadId"=t.id AND m."authorUserId"=${run.userId}
    )) AS allowed FROM threads t WHERE t.id=${run.threadId} AND t."spaceId"=${run.spaceId}`;
  if (!row?.allowed) throw new IsolationError();
}

/** Check the sender, including when a service caller carries a system database scope. */
export async function koalaRequireWritableThread(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaAccessScope,
  threadId: string,
) {
  const [row] = await db.$queryRaw<Array<{ visible: boolean; writable: boolean }>>`
    SELECT koala_can_read_thread(id,${scope.userId}) AS visible,
      koala_can_write_thread(id,${scope.userId}) AS writable
    FROM threads WHERE id=${threadId} AND "spaceId"=${scope.spaceId}`;
  if (!row?.visible) throw new IsolationError();
  if (!row.writable) throw new ClientError("FORBIDDEN", "This chat is read-only");
}
