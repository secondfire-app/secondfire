import type { NotificationMessage } from "@secondfire/adapter-kit";

// A colleague's message and a memory suggestion are also called completions.
export function webAlert(message: NotificationMessage) {
  if (message.kind === "completion") return !!message.runId;
  return (
    message.kind === "help" &&
    message.attention !== false &&
    !!(message.webMessageId || message.messageId)
  );
}
