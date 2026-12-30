import type { HomeMailRevision } from "@secondfire/contracts";
import type { Prisma, PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  appendEventInTransaction,
  changeMessageBlocks,
  createThreadMessageInTransaction,
  pendingAskIn,
} from "@secondfire/db";
import { pilotEnabled, pilotWorkspaceAppEnabled } from "@secondfire/secondfire/runtime";
import { messagesFor } from "../../mcp/secondfire-gmail.js";
import { correctMail, mailFingerprint } from "../../mcp/secondfire-gmail-send.js";
import { markCardText } from "../approval-ask.js";
import type { Viewer } from "./receipt.js";
import { liveSession, lockThread, readProposal } from "./review.js";

/** Saving never answers the question. Replacing the message invalidates even a client that
 * only sends a run and message ID. The original effect, expiry and immutable files stay put. */
export async function reviseMail(
  {
    prisma,
    events,
  }: { prisma: PrismaClient; events: Pick<ThreadEvents, "notify" | "publishSpaceChange"> },
  actor: Viewer,
  sessionId: string,
  input: HomeMailRevision,
) {
  if (!pilotEnabled() || !pilotWorkspaceAppEnabled("dashboard")) return null;
  const { spaceId, userId } = actor;
  const { threadId, messageId, botId, runId, approvalEffectId } = input;
  const scope = { threadId, botId, runId, spaceId };
  const saved = await prisma.$transaction(async (tx) => {
    await lockThread(tx, spaceId, threadId);
    if (!(await liveSession(tx, actor, sessionId))) return;
    const proposal = await readProposal(tx, actor, input, "lock");
    if (!proposal?.review?.editable || proposal.review.version !== input.version) return;

    const effect = await tx.externalEffect.findUniqueOrThrow({
      where: { id: approvalEffectId },
      select: { request: true },
    });
    const m = await messagesFor({ prisma: tx, userId });
    const revision = correctMail(effect.request, input, m);
    if (!revision) return;
    const previous = await tx.message.findUniqueOrThrow({
      where: { id: messageId },
      select: { id: true, blocks: true },
    });
    const pending = pendingAskIn(previous);
    if (!pending || pending.ask.approvalEffectId !== approvalEffectId) return;
    const { secondfireGate: gate, detail = "" } = pending.ask;
    // The corrected text gets a fingerprint of its own. Whatever else the card showed must still be
    // what its first one says, and a card without one stays without: it cannot send anything.
    const fingerprint = mailFingerprint(revision.request);
    if (gate?.fingerprints && gate.fingerprints[0] !== mailFingerprint(effect.request)) return;
    // What the work waits for and until when stays above the corrected text.
    const text = [markCardText(revision.before), revision.before].find((own) =>
      detail.endsWith(own),
    );
    const lead = text === undefined ? "" : detail.slice(0, -text.length);
    const retired = changeMessageBlocks(previous, (block) =>
      block === pending.entry ? { kind: "text", text: m.NlbcGK.translation } : block,
    );
    if (!retired) return;

    await tx.externalEffect.update({
      where: { id: approvalEffectId, status: "intended", homeSendId: null },
      data: {
        request: revision.request as Prisma.InputJsonValue,
        homeSendRevision: { increment: 1 },
      },
    });
    await tx.message.update({ where: { id: messageId }, data: { blocks: retired.stored } });
    await appendEventInTransaction(tx, {
      ...scope,
      type: "thread.message.updated",
      payload: { messageId, role: "bot", blocks: retired.blocks },
    });
    const blocks = [
      {
        ...pending.ask,
        detail: `${lead}${markCardText(revision.detail)}`,
        ...(gate?.fingerprints && fingerprint
          ? { secondfireGate: { ...gate, fingerprints: [fingerprint] } }
          : {}),
      },
    ];
    const next = await createThreadMessageInTransaction(tx, {
      threadId,
      botId,
      runId,
      role: "bot",
      blocks,
      markUnread: false,
    });
    const { seq } = await appendEventInTransaction(tx, {
      ...scope,
      type: "thread.message.created",
      payload: { messageId: next.id, role: "bot", blocks },
    });
    return {
      seq,
      target: { threadId, botId, runId, approvalEffectId, messageId: next.id, blockIndex: 0 },
    };
  });
  if (!saved) return null;
  await events.notify(threadId, saved.seq);
  await events.publishSpaceChange?.(spaceId, "runs");
  return saved.target;
}
