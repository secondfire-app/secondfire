import { t } from "@lingui/core/macro";
import { DASHBOARD_CARD_GONE_ERROR, DASHBOARD_CARD_NOT_YOURS_ERROR } from "@secondfire/contracts";

/** Why a Dashboard card could not be dismissed, for the web app and the phone. */
export function dashboardRefusalText(message: unknown): string | undefined {
  if (message === DASHBOARD_CARD_GONE_ERROR) return t`This card is no longer available.`;
  if (message === DASHBOARD_CARD_NOT_YOURS_ERROR)
    return t`Only the person who started this work can dismiss this card.`;
}
