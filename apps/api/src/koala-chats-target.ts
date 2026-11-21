import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { createKoalaChatsService, createRepos, IsolationError } from "@rakazo/db";

/** Explicit thread openings audit oversight; legacy clients resolve their stable personal chat. */
export async function koalaChatTarget(
  prisma: PrismaClient,
  actor: Actor,
  input: { botId: string; threadId?: string },
  options: { includeArchived?: boolean },
) {
  const chats = createKoalaChatsService(prisma);
  const threadId = input.threadId ?? (await chats.legacyTarget(actor, input.botId));
  const chat = await chats.open(actor, threadId);
  // Koala fork, team: a team's chat is answered by its current leader (koala-chat-team-send.ts).
  const botId = chat.team ? await chats.leaderOf(actor, threadId) : chat.botId;
  if (input.botId !== chat.botId && input.botId !== botId) throw new IsolationError();
  const bot = chat.readOnly
    ? { id: botId, spaceId: actor.spaceId, name: "", computer: null }
    : await createRepos(prisma).getBot(actor, botId, options);
  return { kind: "bot" as const, botId: bot.id, threadId, bot, readOnly: chat.readOnly };
}
