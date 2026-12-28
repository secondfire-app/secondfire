import { t } from "@lingui/core/macro";
import { errorCode } from "@secondfire/core";

export function pilotErrorText(error: unknown): string | undefined {
  switch (errorCode(error)) {
    case "secondfire_pilot_not_admitted":
      return t`This installation does not offer Pilot. Whoever manages it can turn it on.`;
    case "secondfire_pilot_private_required":
      return t`Turn on “Own computer” first.`;
    case "secondfire_pilot_guest":
      return t`Pilot is not available for guests or for their bots.`;
    case "secondfire_pilot_receivers":
      return t`Who receives the images has changed. Read the notice again.`;
    case "secondfire_pilot_stop_unconfirmed":
      return t`The computer still does not confirm the Stop. Try again in a moment.`;
  }
}
