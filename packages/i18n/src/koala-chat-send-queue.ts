import { t } from "@lingui/core/macro";
import {
  CHAT_QUEUE_BUSY_ERROR_CODE,
  CHAT_QUEUE_GONE_ERROR_CODE,
  QUESTION_WAITING_ERROR_CODE,
} from "@rakazo/contracts";
import { errorCode } from "@rakazo/core";

/** Why the chat send queue turned an action down, in words the person can act on. */
export function chatQueueErrorText(error: unknown): string | undefined {
  switch (errorCode(error)) {
    case QUESTION_WAITING_ERROR_CODE:
      return t`The bot just asked you something. Answer it, then send the queued message.`;
    case CHAT_QUEUE_BUSY_ERROR_CODE:
      return t`Send all works only while the bot is idle.`;
    case CHAT_QUEUE_GONE_ERROR_CODE:
      return t`This message was already sent, deleted or opened for editing elsewhere.`;
    default:
      return undefined;
  }
}
