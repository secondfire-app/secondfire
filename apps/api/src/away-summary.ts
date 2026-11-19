import type { AwaySummary, AwaySummaryRow } from "@rakazo/contracts";
import { isAwaySummaryTrigger, MessageBlock, readKoalaAppearance } from "@rakazo/contracts";
import {
  botMessageContext,
  displayName,
  isKoalaPersonStartedRun,
  TAKEOVER_COMPUTER_PENDING_STATE,
  truncatePlainText,
  userRunError,
} from "@rakazo/core";
import type { AwaySummaryCandidate, Prisma, PrismaClient } from "@rakazo/db";
import {
  koalaFilterBotFacet,
  readAwaySummaryCandidates,
  readAwaySummaryCursor,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";

const awayRunSelect = {
  id: true,
  userId: true,
  spaceId: true,
  botId: true,
  threadId: true,
  status: true,
  trigger: true,
  error: true,
  bot: { select: { name: true, color: true, koalaAppearance: true } },
  task: { select: { prompt: true } },
  routine: { select: { name: true } },
  sourceMessage: { select: { role: true, botId: true, blocks: true } },
  thread: { select: { groupId: true, group: { select: { name: true } } } },
  externalMessage: { select: { senderName: true } },
} satisfies Prisma.RunSelect;
export type AwayRun = Prisma.RunGetPayload<{ select: typeof awayRunSelect }>;

function line(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length <= 160 ? text : `${truncatePlainText(text, 159)}…`;
}

export function buildAwaySummaryRow(
  run: AwayRun,
  candidate: AwaySummaryCandidate,
  message?: { id: string; blocks: unknown },
  sourceBotName = "",
): AwaySummaryRow | null {
  const group =
    run.status === "waiting_input" || run.status === "waiting_takeover"
      ? "waiting"
      : run.status === "failed"
        ? "failed"
        : run.status === "completed"
          ? "done"
          : null;
  if (!group) return null;
  // Koala: what waits for the person's answer is listed whoever started the run; finished or
  // failed work is only what came without them starting it, as before.
  if (group !== "waiting") {
    if (!isAwaySummaryTrigger(run.trigger, run.sourceMessage?.role)) return null;
    if (isKoalaPersonStartedRun(run.trigger, run.sourceMessage?.role === "user")) return null;
  }
  const parsed = MessageBlock.array().safeParse(message?.blocks);
  const blocks = parsed.success ? parsed.data : [];
  const question = blocks.find((block) => block.kind === "ask" && block.status !== "answered");
  const takeover = blocks.find(
    (block) => block.kind === "computer" && block.state === TAKEOVER_COMPUTER_PENDING_STATE,
  );
  if (run.status === "waiting_input" && !question) return null;
  const preview =
    group === "failed"
      ? userRunError(run.error ?? "")
      : question?.kind === "ask" && group === "waiting"
        ? question.text
        : takeover?.kind === "computer" && group === "waiting"
          ? takeover.text
          : blocks
              .filter((block) => block.kind === "text")
              .map((block) => block.text)
              .join(" ");
  let task: AwaySummaryRow["task"] = {
    kind: "request",
    text: line(run.routine?.name || run.task.prompt),
  };
  const source = MessageBlock.array().safeParse(run.sourceMessage?.blocks);
  const channel = source.success
    ? source.data.find((block) => block.kind === "channel_message")
    : undefined;
  if (run.trigger === "follow_up") {
    const handoff = source.success
      ? source.data.find((block) => block.kind === "handoff")
      : undefined;
    const text =
      handoff?.kind === "handoff"
        ? handoff.text
        : source.success
          ? source.data
              .filter((block) => block.kind === "text")
              .map((block) => block.text)
              .join(" ")
          : "";
    task = { kind: "handoff", from: line(sourceBotName), text: line(text) };
  } else if (run.trigger === "bot_message") {
    const handoff = source.success ? botMessageContext(source.data) : undefined;
    task = {
      kind: "handoff",
      from: line(displayName(handoff?.fromBotName, "")),
      text: line(handoff?.text ?? ""),
    };
  } else if (channel?.kind === "channel_message") {
    task = { kind: "message", from: line(displayName(channel.fromLabel, channel.fromAddress)) };
  } else if (run.trigger === "messaging" || run.trigger === "webhook") {
    task = { kind: "message", from: line(displayName(run.externalMessage?.senderName, "")) };
  }
  return {
    runId: run.id,
    botId: run.botId,
    botName: displayName(run.bot.name, ""),
    color: run.bot.color,
    koalaAppearance: readKoalaAppearance(run.bot.koalaAppearance) ?? null,
    group,
    task,
    preview: line(preview),
    hasAttachment: blocks.some((block) => block.kind === "file" || block.kind === "image"),
    occurredAt: candidate.eventAt.toISOString(),
    threadId: run.threadId,
    groupId: run.thread.groupId,
    groupName: run.thread.group?.name ?? null,
    messageId: message?.id ?? null,
  };
}

async function getAwaySummaryForActor(
  prisma: PrismaClient,
  actor: { userId: string; spaceId: string },
  now = new Date(),
): Promise<AwaySummary> {
  const cursor = await readAwaySummaryCursor(prisma, actor, now);
  const candidates = await readAwaySummaryCandidates(prisma, actor, cursor, now);
  const snapshot = {
    since: cursor.since.toISOString(),
    asOf: now.toISOString(),
    hasMore: candidates.some((row) => row.hasMore),
  };
  if (!candidates.length) return { ...snapshot, rows: [] };
  // ORM reads retain the existing content decryption and redactions. Never read checkpoint/tool history.
  const [runs, messages] = await Promise.all([
    prisma.run.findMany({
      where: {
        userId: actor.userId,
        spaceId: actor.spaceId,
        id: { in: candidates.map((row) => row.id) },
      },
      select: awayRunSelect,
      take: 200,
    }),
    prisma.message.findMany({
      where: {
        id: { in: candidates.flatMap((row) => (row.messageId ? [row.messageId] : [])) },
        thread: { spaceId: actor.spaceId },
      },
      select: { id: true, blocks: true },
      take: 200,
    }),
  ]);
  // Delivery blocks are encrypted at rest: compare their decoded sender with only this
  // account's matching identities, which may be linked to agents in its other Spaces.
  const channelSenders = new Map<string, { provider: string; address: string }>();
  for (const run of runs) {
    if (run.trigger !== "messaging") continue;
    const source = MessageBlock.array().safeParse(run.sourceMessage?.blocks);
    const channel = source.success
      ? source.data.find((block) => block.kind === "channel_message")
      : undefined;
    if (channel?.kind === "channel_message")
      channelSenders.set(run.id, { provider: channel.provider, address: channel.fromAddress });
  }
  const ownIdentities = channelSenders.size
    ? await runAsSystem("exclude only this account's own channel senders across its Spaces", () =>
        prisma.messagingIdentity.findMany({
          where: { userId: actor.userId, OR: [...channelSenders.values()] },
          select: { provider: true, address: true },
          take: 200,
        }),
      )
    : [];
  const ownAddresses = new Set(
    ownIdentities.map(({ provider, address }) => JSON.stringify([provider, address])),
  );
  const sourceIds = [
    ...new Set(
      runs.flatMap((run) =>
        run.trigger === "follow_up" && run.sourceMessage?.botId ? [run.sourceMessage.botId] : [],
      ),
    ),
  ];
  const sourceBots = sourceIds.length
    ? await prisma.bot.findMany({
        where: { spaceId: actor.spaceId, id: { in: sourceIds } },
        select: { id: true, name: true },
        take: 200,
      })
    : [];
  const sourceNames = new Map(sourceBots.map((bot) => [bot.id, displayName(bot.name, "")]));
  const byRun = new Map(
    (await koalaFilterBotFacet(prisma, actor, runs, "activity")).map((run) => [run.id, run]),
  );
  const byMessage = new Map(messages.map((message) => [message.id, message]));
  return {
    ...snapshot,
    rows: candidates.flatMap((candidate) => {
      const run = byRun.get(candidate.id);
      // A resumed/finished run will be reconsidered with its new outcome on the next read.
      if (!run || run.status !== candidate.status) return [];
      const sender = channelSenders.get(run.id);
      if (sender && ownAddresses.has(JSON.stringify([sender.provider, sender.address]))) return [];
      const row = buildAwaySummaryRow(
        run,
        candidate,
        candidate.messageId ? byMessage.get(candidate.messageId) : undefined,
        sourceNames.get(run.sourceMessage?.botId ?? ""),
      );
      return row ? [row] : [];
    }),
  };
}

export function getAwaySummary(
  prisma: PrismaClient,
  actor: { userId: string; spaceId: string },
  now = new Date(),
): Promise<AwaySummary> {
  return runAsTenant(actor, () => getAwaySummaryForActor(prisma, actor, now));
}
