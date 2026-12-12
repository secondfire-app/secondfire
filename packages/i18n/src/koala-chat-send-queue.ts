import { t } from "@lingui/core/macro";
import { QUESTION_WAITING_ERROR_CODE } from "@rakazo/contracts";
import { errorCode } from "@rakazo/core";

/** Why a queued message did not go: the bot asked the person something first. */
export function chatQueueErrorText(error: unknown): string | undefined {
  return errorCode(error) === QUESTION_WAITING_ERROR_CODE
    ? t`The bot just asked you something. Answer it, then send the queued message.`
    : undefined;
}
