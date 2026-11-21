import type { Actor } from "@rakazo/contracts";
import { mentionedGroupBotIds } from "@rakazo/core";
import type { Prisma } from "@rakazo/db";
import { koalaChatOtherAgents } from "@rakazo/db";

/**
 * Koala fork, team (21/11/2026), proposal approved by the owner: in a chat with more agents (a
 * team's chat, or agents and teams added to a chat), the chat's agent (a team's leader) always
 * answers; another agent of the chat answers only when the message names it or replies to its
 * message. Never all together. The leader can also hand it work (add_chat_agent).
 */
type Tx = Prisma.TransactionClient;
type MentionInput = { text?: string; mentions?: unknown[] };

/**
 * Koala fork, nome e ruolo (draft 3): «@Tutto il team» (or its chip, or «@everyone») in the menu
 * of a team's chat names every agent of the chat, as the person chose it by hand.
 */
const EVERYONE = /(^|\s)@(tutto il team|everyone on the team|everyone)(?=$|[\s.,;:!?])/iu;
function namesEveryone(input: MentionInput) {
  return (
    EVERYONE.test(input.text ?? "") ||
    (input.mentions ?? []).some(
      (mention) =>
        mention !== null &&
        typeof mention === "object" &&
        (mention as { kind?: string }).kind === "everyone",
    )
  );
}

function chipIds(mentions: unknown[] | undefined) {
  return (mentions ?? []).flatMap((mention) =>
    typeof mention === "string"
      ? [mention]
      : mention && typeof mention === "object" && (mention as { kind?: string }).kind === "bot"
        ? [String((mention as { id?: unknown }).id)]
        : [],
  );
}

/** The other agents of the chat this message names or replies to. */
export async function koalaChatNamedAgents(
  tx: Tx,
  _actor: Actor,
  target: { threadId: string; botId: string },
  input: MentionInput,
  replyToMessageId: string | undefined,
): Promise<string[]> {
  const chips = chipIds(input.mentions);
  // Only a name («@…» or a chip) or a reply can call another agent: most sends read nothing.
  if (!input.text?.includes("@") && !chips.length && !replyToMessageId) return [];
  const members = await koalaChatOtherAgents(tx, target.threadId);
  if (!members.length) return [];
  const named = new Set(
    namesEveryone(input)
      ? members.map((member) => member.id)
      : mentionedGroupBotIds({ text: input.text ?? "", members, explicitMentions: chips }),
  );
  if (replyToMessageId) {
    const [parent] = await tx.$queryRaw<Array<{ botId: unknown }>>`
      SELECT "botId" FROM messages WHERE id=${replyToMessageId} AND "threadId"=${target.threadId} AND role='bot'`;
    const botId = typeof parent?.botId === "string" ? parent.botId : undefined;
    if (botId && members.some((member) => member.id === botId)) named.add(botId);
  }
  named.delete(target.botId);
  return [...named];
}

/** A run for each named agent, on the person's message, like a group member named in a send. */
export async function koalaStartNamedRuns(
  tx: Tx,
  actor: Actor,
  target: { threadId: string },
  message: { id: string },
  botIds: readonly string[],
  prompt: string,
  clientNonce: (botId: string) => string | undefined,
) {
  const runs: Array<{ id: string; status: string }> = [];
  for (const botId of botIds) {
    const active = await tx.run.findFirst({
      where: {
        threadId: target.threadId,
        botId,
        status: { in: ["queued", "running", "waiting_input", "waiting_takeover"] },
      },
      select: { id: true, userId: true },
    });
    if (active) {
      // Busy on this chat: it reads the message as soon as it can, as in a group.
      await tx.steeringMessage.create({
        data: {
          messageId: message.id,
          botId,
          userId: actor.userId,
          runId: active.userId === actor.userId ? active.id : null,
        },
      });
      continue;
    }
    const task = await tx.task.create({
      data: {
        spaceId: actor.spaceId,
        botId,
        threadId: target.threadId,
        userId: actor.userId,
        prompt,
        status: "queued",
      },
    });
    runs.push(
      await tx.run.create({
        data: {
          spaceId: actor.spaceId,
          botId,
          threadId: target.threadId,
          taskId: task.id,
          userId: actor.userId,
          status: "queued",
          trigger: "user",
          clientNonce: clientNonce(botId),
          sourceMessageId: message.id,
        },
        select: { id: true, status: true },
      }),
    );
  }
  return runs;
}
