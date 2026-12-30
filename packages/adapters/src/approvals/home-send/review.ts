import { createHash } from "node:crypto";
import type { HomeMail, HomeMailRequest } from "@secondfire/contracts";
import { CATALOG_APPROVAL_TOOL, parseEmailAddressList } from "@secondfire/contracts";
import { isApprovalAskBlock } from "@secondfire/core";
import { stableJsonValue } from "@secondfire/core/node/approval-effect-key";
import { canReadThreadBlocks, dashboardVisibility, storedMessageBlocks } from "@secondfire/db";
import { originalMail, singleMailbox } from "../../mcp/secondfire-gmail-send.js";
import { approvalRequestRoute } from "../approval-effect.js";
import { reviewedMail } from "../secondfire-mail-attachments.js";
import type { Db, Viewer } from "./receipt.js";
import { publicReceipt, receipt, sameCard } from "./receipt.js";

function oneAddress(value: string) {
  // A comma in a quoted display name is still part of that name.
  const mailbox = /^(?:"[^"<>@;\r\n]+"|[^"<>@,;\r\n]+) <([^<>\s]+)>$/u.exec(value);
  return parseEmailAddressList(mailbox?.[1] ?? value)?.length === 1;
}

/** Only one complete, unambiguous plain message. Every other case keeps the full approval path. */
export function simpleSend(mail: HomeMail) {
  return (
    !!mail.account?.trim() &&
    !mail.html &&
    !mail.reply &&
    !mail.cc &&
    !mail.bcc &&
    !!mail.subject.trim() &&
    !!mail.body.trim() &&
    ![mail.account, mail.to, mail.subject, mail.body].some((value) =>
      /\p{Bidi_Control}/u.test(value),
    ) &&
    oneAddress(mail.to) &&
    mail.attachments.length <= 1 &&
    mail.attachments.every((file) => file.previewable && !/\p{Bidi_Control}/u.test(file.name))
  );
}

/** Lock the same thread as a card answer before reading mutable inputs. */
export async function lockThread(tx: Db, spaceId: string, threadId: string) {
  await tx.$queryRaw`SELECT id FROM threads WHERE id=${threadId} AND "spaceId"=${spaceId} FOR UPDATE`;
}

export async function liveSession(tx: Db, { userId, spaceId }: Viewer, sessionId: string) {
  const rows = await tx.$queryRaw<{ ok: number }[]>`
    SELECT 1 AS ok FROM session s JOIN space_members m ON s."userId"=m."userId"
    WHERE s.id=${sessionId} AND s."userId"=${userId} AND m."spaceId"=${spaceId}
      AND s."expiresAt" > clock_timestamp() AT TIME ZONE 'UTC'
    FOR SHARE OF s,m
  `;
  return rows.length === 1;
}

/** Called for the visible proposal, at reservation and again in the ordinary answer transaction. */
export async function readProposal(
  db: Db,
  actor: Viewer,
  input: HomeMailRequest,
  mode: "read" | "offer" | "lock" = "read",
): Promise<HomeMail | null> {
  const { botId, threadId, messageId, blockIndex, runId, approvalEffectId, preview } = input;
  const { spaceId, userId } = actor;
  if (mode === "lock") {
    await db.$queryRaw`SELECT id FROM runs WHERE id=${runId} AND "spaceId"=${spaceId} FOR UPDATE`;
    await db.$queryRaw`SELECT id FROM messages WHERE id=${messageId} AND "threadId"=${threadId} FOR UPDATE`;
    await db.$queryRaw`SELECT id FROM external_effects WHERE id=${approvalEffectId} AND "spaceId"=${spaceId} FOR UPDATE`;
  }
  const { where } = await dashboardVisibility(db, actor);
  const message = await db.message.findFirst({
    where: {
      id: messageId,
      threadId,
      runId,
      role: "bot",
      thread: { ...where, groupId: null, OR: [{ botId }, { memberBotId: botId }] },
    },
    select: { id: true, blocks: true },
  });
  if (!message || !canReadThreadBlocks(message.blocks, actor.userId)) return null;
  const blocks = storedMessageBlocks(message);
  const block = blocks[blockIndex];
  if (
    block?.kind !== "ask" ||
    block.status !== "pending" ||
    block.dismissed ||
    block.expired ||
    block.approvalEffectId !== approvalEffectId ||
    block.detailFormat !== "text" ||
    !block.detail
  )
    return null;
  const effect = await db.externalEffect.findFirst({
    where: {
      id: approvalEffectId,
      runId,
      spaceId,
      status: "intended",
      run: { spaceId, userId, threadId, botId, status: "waiting_input" },
    },
    select: {
      request: true,
      kind: true,
      batchActions: true,
      homeSendId: true,
      homeSendRevision: true,
      approvalDeadline: true,
      run: { select: { trigger: true } },
    },
  });
  if (!effect) return null;
  const route = approvalRequestRoute(effect.request, CATALOG_APPROVAL_TOOL);
  if (mode === "lock" && route?.connectorId === "mcp") {
    await db.$queryRaw`SELECT id FROM mcp_servers WHERE id=${route.resourceId} AND "userId"=${userId} FOR SHARE`;
  }
  const reviewed = await reviewedMail(db, actor, botId, effect.request, block.detail, preview);
  if (!reviewed) return null;
  // Preserve the attachment-only response when the server cannot offer a hold.
  const { account, ...original } = reviewed;
  const fallback = original.attachments.length ? original : null;
  const mail: HomeMail = { ...original, account, deadline: effect.approvalDeadline?.toISOString() };
  if (
    mode === "read" ||
    (mode === "offer" && preview !== 0 && !effect.homeSendId) ||
    (mode === "offer" && !effect.homeSendId && mail.attachments.some((file) => !file.preview)) ||
    (effect.approvalDeadline &&
      !effect.homeSendId &&
      effect.approvalDeadline.getTime() <= Date.now() + 5000) ||
    !simpleSend(mail) ||
    !singleMailbox(effect.request) ||
    !isApprovalAskBlock(block) ||
    block.actions?.length !== 2 ||
    block.outgoingDraft ||
    block.computerProposal ||
    block.instructionUpdate ||
    effect.batchActions ||
    blocks.filter((b) => b.kind === "ask" && b.status !== "answered").length !== 1 ||
    !["user", "follow_up", "routine"].includes(effect.run.trigger) ||
    (effect.run.trigger === "routine" && !effect.approvalDeadline)
  )
    return fallback;
  // A rolling upgrade can still have writers that predate Home. Wait for the database guard.
  const [guard] = await db.$queryRaw<{ ready: boolean }[]>`
    SELECT EXISTS (SELECT FROM pg_constraint c WHERE conrelid='external_effects'::regclass
      AND conname='home_send_before_approval' AND contype='c' AND (to_jsonb(c)->>'conenforced') IS DISTINCT FROM 'false') AS ready`;
  if (!guard?.ready) return fallback;
  const version = createHash("sha256")
    .update(
      stableJsonValue({
        userId,
        spaceId,
        botId,
        threadId,
        messageId,
        blockIndex,
        runId,
        approvalEffectId,
        account: mail.account,
        deadline: mail.deadline ?? null,
        revision: effect.homeSendRevision,
        kind: effect.kind,
        trigger: effect.run.trigger,
        request: effect.request,
        block,
      }),
    )
    .digest("hex");
  if (effect.homeSendId) {
    const row = await receipt(db, effect.homeSendId);
    if (row?.state !== "held" || row.version !== version || !sameCard(row, actor, input))
      return fallback;
    mail.review = { version, held: publicReceipt(row) };
  } else {
    mail.review = { version };
    if (mail.subject.length <= 500 && mail.body.length <= 20_000) mail.review.editable = true;
  }
  const draft = originalMail(effect.request);
  if (draft) mail.review.original = draft;
  return mail;
}
