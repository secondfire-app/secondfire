import { secondfireMobileReturns } from "@rakazo/contracts";

export function mobileReturns() {
  return (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1"
    ? secondfireMobileReturns
    : undefined;
}
