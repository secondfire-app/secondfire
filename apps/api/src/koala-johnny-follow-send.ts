import type { Actor } from "@rakazo/contracts";
import { mentionedGroupBotIds } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { koalaChatOtherAgents, koalaJohnnyFollowCase, koalaJohnnyFollows } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { ThreadTarget } from "./threads/thread-target.js";

/**
 * Koala fork, «Johnny segue questa chat» (22/11/2026), asked by the owner. In a chat Johnny
 * follows, a person's message reaches the direction as a case without «@Johnny», and the chat's
 * agent answers only when the message names it with «@nome»: no noise, no turns on the owner's
 * subscriptions. The agent still reads the message in the history on its next turn.
 */
type SendInput = { text?: string; mentions?: unknown[]; artifactIds?: string[] };

function chipIds(mentions: unknown[] | undefined) {
  return (mentions ?? []).flatMap((mention) =>
    typeof mention === "string"
      ? [mention]
      : mention && typeof mention === "object" && (mention as { kind?: string }).kind === "bot"
        ? [String((mention as { id?: unknown }).id)]
        : [],
  );
}

/** Whether Johnny follows the chat, and whether this message should hold its agents back. */
export async function koalaJohnnyFollowSend(
  prisma: PrismaClient,
  actor: Actor,
  target: ThreadTarget,
  input: SendInput,
): Promise<{ followed: boolean; hold: boolean }> {
  const followed = await koalaJohnnyFollows(prisma, actor.spaceId, target.threadId).catch(
    (error: unknown) => {
      getLogger().error("koala johnny follow state", error);
      return false;
    },
  );
  if (!followed) return { followed: false, hold: false };
  // A group decides inside its own send: a message that names no member wakes none.
  if (target.kind !== "bot") return { followed, hold: true };
  const members = [
    { id: target.botId, name: target.bot.name },
    ...(await koalaChatOtherAgents(prisma, target.threadId).catch(() => [])),
  ];
  const named = mentionedGroupBotIds({
    text: input.text ?? "",
    members,
    explicitMentions: chipIds(input.mentions),
  });
  return { followed, hold: named.length === 0 };
}

/**
 * After the person's message went out: its case for the direction. Never fails the send. Returns
 * the case, and whether the message joined one already open for its short window.
 */
export async function koalaJohnnyFollowAfterSend(
  prisma: PrismaClient,
  actor: Actor,
  target: ThreadTarget,
  input: SendInput,
  sentSeq: number,
): Promise<{ id: string; grouped: boolean } | undefined> {
  try {
    const message = await prisma.message.findFirst({
      where: { threadId: target.threadId, seq: sentSeq, authorUserId: actor.userId },
      select: { id: true },
    });
    const files = input.artifactIds?.length ?? 0;
    const words = input.text?.trim() ?? "";
    return await koalaJohnnyFollowCase(
      prisma,
      { spaceId: actor.spaceId, userId: actor.userId },
      {
        chatThreadId: target.threadId,
        chatBotId: target.kind === "bot" ? target.botId : null,
        chatGroupId: target.kind === "group" ? target.groupId : null,
        sourceMessageRef: message?.id ?? null,
        summary: [words, files ? `[${files} file]` : ""].filter(Boolean).join(" "),
        // The thread first: the direction's line keeps the start of this text.
        checked: `chat seguita ${target.threadId} (${
          target.kind === "bot" ? `chat di ${target.bot.name}` : `gruppo «${target.groupName}»`
        })`,
      },
    );
  } catch (error) {
    getLogger().error("koala johnny follow case not passed to the direction", error);
    return undefined;
  }
}
