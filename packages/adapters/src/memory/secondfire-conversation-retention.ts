import type { SemanticMemoryProvider } from "@rakazo/adapter-kit";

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
