import { secondfireMobileReturns } from "@secondfire/contracts";

export function mobileReturns() {
  return process.env.EXPO_PUBLIC_SECONDFIRE_PILOT === "1" ? secondfireMobileReturns : undefined;
}
