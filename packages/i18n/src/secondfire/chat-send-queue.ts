import { t } from "@lingui/core/macro";
import {
  CHAT_MOVED_ERROR_CODE,
  CHAT_QUEUE_BUSY_ERROR_CODE,
  CHAT_QUEUE_FILE_UNAVAILABLE_ERROR_CODE,
  CHAT_QUEUE_GONE_ERROR_CODE,
  CHAT_QUEUE_INVALID_ERROR_CODE,
  CHAT_QUEUE_NO_CHAT_ERROR_CODE,
  QUESTION_WAITING_ERROR_CODE,
} from "@secondfire/contracts";
import { errorCode } from "@secondfire/core";

/** Why the chat send queue turned an action down, in words the person can act on. */
export function chatQueueErrorText(error: unknown): string | undefined {
  switch (errorCode(error)) {
    case QUESTION_WAITING_ERROR_CODE:
      return t`The bot just asked you something. Answer it, then send the queued message.`;
    case CHAT_QUEUE_BUSY_ERROR_CODE:
      return t`Send all works only while the bot is idle.`;
    case CHAT_QUEUE_GONE_ERROR_CODE:
      return t`This message was already sent, deleted or opened for editing elsewhere.`;
    case CHAT_QUEUE_INVALID_ERROR_CODE:
      return t`The queue could not take this request. Reload the page and try again.`;
    case CHAT_QUEUE_FILE_UNAVAILABLE_ERROR_CODE:
      return t`A file in this message is no longer available in this chat.`;
    case CHAT_QUEUE_NO_CHAT_ERROR_CODE:
      return t`This chat is gone, or you can no longer see it.`;
    case CHAT_MOVED_ERROR_CODE:
      return t`This chat changed. Open it again to send.`;
    default:
      return undefined;
  }
}
