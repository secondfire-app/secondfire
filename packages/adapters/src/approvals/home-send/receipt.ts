import type { HomeSendInput, HomeSendReceipt, HomeSendTarget } from "@secondfire/contracts";
import type { Prisma } from "@secondfire/db";

export type Viewer = { spaceId: string; userId: string };
export type Db = Prisma.TransactionClient;

export type HeldSend = Viewer &
  HomeSendTarget & {
    sessionId: string;
    version: string;
    state: HomeSendReceipt["state"];
    releaseAt: Date;
    serverTime: Date;
  };

/** The same clock decides both sides of the boundary. Never trust a client timestamp. */
export async function receipt(db: Db, version: string) {
  const [row] = await db.$queryRaw<HeldSend[]>`
    SELECT id AS version,space_id AS "spaceId",user_id AS "userId",session_id AS "sessionId",
      bot_id AS "botId",thread_id AS "threadId",message_id AS "messageId",block_index AS "blockIndex",
      run_id AS "runId",effect_id AS "approvalEffectId",state,release_at AS "releaseAt",clock_timestamp() AS "serverTime"
    FROM secondfire_home_sends WHERE id=${version}
  `;
  return row;
}

export function sameCard(a: HeldSend, viewer: Viewer, b: HomeSendTarget) {
  return (
    a.userId === viewer.userId &&
    a.spaceId === viewer.spaceId &&
    a.threadId === b.threadId &&
    a.messageId === b.messageId &&
    a.botId === b.botId &&
    a.blockIndex === b.blockIndex &&
    a.runId === b.runId &&
    a.approvalEffectId === b.approvalEffectId
  );
}

export function publicReceipt(row: HeldSend): HomeSendReceipt {
  return {
    version: row.version,
    state: row.state,
    serverTime: row.serverTime.toISOString(),
    releaseAt: row.releaseAt.toISOString(),
  };
}

export async function record(
  db: Db,
  { spaceId, userId }: Viewer,
  sessionId: string,
  input: HomeSendInput,
  deadline: Date | null,
) {
  const count = await db.$executeRaw`
    WITH timing AS MATERIALIZED (SELECT clock_timestamp() AS at)
    INSERT INTO secondfire_home_sends
      (id,space_id,user_id,session_id,bot_id,thread_id,message_id,block_index,run_id,effect_id,
        accepted_at,release_at,state)
    SELECT ${input.version},${spaceId},${userId},${sessionId},${input.botId},${input.threadId},
      ${input.messageId},${input.blockIndex},${input.runId},${input.approvalEffectId},
      at,at+interval '5 seconds',${input.action === "cancel" ? "cancelled" : "held"}
    FROM timing
    WHERE ${deadline}::timestamptz IS NULL OR at + interval '5 seconds' < ${deadline}::timestamptz
  `;
  if (!count) return;
  await db.externalEffect.update({
    where: { id: input.approvalEffectId, status: "intended", homeSendId: null },
    data:
      input.action === "cancel"
        ? { homeSendRevision: { increment: 1 } }
        : { homeSendId: input.version },
  });
  return receipt(db, input.version);
}

/** Use the start of the caller's transaction. Time spent checking the session must not eat the end of the window. */
export async function drop(db: Db, row: HeldSend, state: "cancelled" | "invalid") {
  const updated = await db.$executeRaw`
    UPDATE secondfire_home_sends SET state=${state}
    WHERE id=${row.version} AND state='held' AND (${state === "invalid"} OR transaction_timestamp()<release_at)
  `;
  if (!updated) return false;
  await db.externalEffect.updateMany({
    where: { id: row.approvalEffectId, homeSendId: row.version },
    data: { homeSendId: null, homeSendRevision: { increment: 1 } },
  });
  return true;
}
