import { t } from "@lingui/core/macro";
import { RESERVED_REPLY_PAGE_ERROR_CODE } from "@secondfire/contracts";
import { errorCode } from "@secondfire/core";

/** Why a data level turned an action down, in words the person can act on. */
export function dataLevelErrorText(error: unknown): string | undefined {
  if (errorCode(error) === RESERVED_REPLY_PAGE_ERROR_CODE)
    return t`A reply from a Reserved chat stays in that chat, so it cannot become a page.`;
  return undefined;
}
