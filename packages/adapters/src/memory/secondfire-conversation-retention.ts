import type { SemanticMemoryProvider } from "@secondfire/adapter-kit";

export function conversationRetentionRoom(
  thread: {
    botId: string | null;
    groupId: string | null;
    memberBotId: string | null;
    memberUserId: string | null;
  },
  run: { botId: string; userId: string },
  provider: SemanticMemoryProvider,
) {
  const privateMemberUserId =
    thread.memberUserId === run.userId && provider.describe().capabilities.privateMemberScope
      ? thread.memberUserId
      : undefined;
  if (
    thread.botId === run.botId ||
    thread.groupId ||
    (privateMemberUserId && thread.memberBotId === run.botId)
  )
    return { privateMemberUserId };
}

/** The bot a chat teaches: its own, or the one a member talks to in private when memory keeps that apart. */
export function retentionBotId(
  thread: { botId: string | null; memberBotId: string | null },
  provider: SemanticMemoryProvider,
) {
  if (thread.botId) return thread.botId;
  return provider.describe?.()?.capabilities.privateMemberScope ? thread.memberBotId : null;
}
