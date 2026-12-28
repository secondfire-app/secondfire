import type { NotificationMessage } from "@secondfire/adapter-kit";

// A tap only navigates. The authenticated thread owns every decision.
export function proposalNotice(
  botId: string,
  threadId: string,
  messageId?: string,
): NotificationMessage {
  return {
    kind: "help",
    botId,
    threadId,
    messageId,
    title: "Chat update",
    body: "Open the chat to see the update.",
  };
}

export function proposalLink(message: NotificationMessage) {
  return message.kind === "help" && message.messageId ? { messageId: message.messageId } : {};
}
