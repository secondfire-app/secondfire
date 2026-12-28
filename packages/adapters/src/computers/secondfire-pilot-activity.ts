import { isFreefallEnabled } from "@secondfire/core";
import { pilotAtWork } from "@secondfire/db";

export function pilotHoldsComputer(...args: Parameters<typeof pilotAtWork>) {
  return isFreefallEnabled() && pilotAtWork(...args);
}
