import type { DeviceActionId, DeviceActionResult } from "@secondfire/contracts";
import { APP_USAGE_TODAY } from "@secondfire/contracts";

export const PHONE_UNAVAILABLE = {
  error: "That phone is not paired, or the user turned this off on it. Tell the user.",
};
export const NOT_STARTED = {
  error:
    // SECONDFIRE: brand
    "The phone did not pick up the request in time. Secondfire must be open on it; ask the user to open it and try again.",
};
export const NO_ANSWER = { error: "The phone started but did not answer in time. Try again." };

/** What the run sees for a device's answer; it is also what the effect keeps. */
export function deviceToolResult<A extends DeviceActionId>(
  action: A,
  result: DeviceActionResult<A>,
): unknown {
  switch (action) {
    case APP_USAGE_TODAY:
      if (result.status === "permission_required")
        return {
          error:
            // SECONDFIRE: brand
            "Usage access is off on that phone. Ask the user to allow it from Secondfire's settings on the phone.",
        };
      if (result.status === "unavailable")
        return { error: "The phone could not read its app usage just now." };
      return result;
  }
}
