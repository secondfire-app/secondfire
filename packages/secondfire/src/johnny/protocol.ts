import { readSecondfireEnv } from "@secondfire/core";

export function parseJohnnySwitch(value: string | undefined) {
  switch (value?.trim().toLowerCase() ?? "") {
    case "true":
    case "1":
      return true;
    case "":
    case "false":
    case "0":
      return false;
    default:
      throw new Error("Invalid SECONDFIRE_JOHNNY_ENABLED: use true or false");
  }
}

export const johnnyEnabled = () => parseJohnnySwitch(readSecondfireEnv("JOHNNY_ENABLED"));
export const johnnyReviewer = () =>
  readSecondfireEnv("JOHNNY_REVIEWER_USER_ID")?.trim() || undefined;
export const mentionsJohnny = (text: string) =>
  /(^|[^\p{L}\p{N}_@])@johnny(?![\p{L}\p{N}_])/iu.test(text);
export const johnnyHeartbeat = 5_000;
export const johnnyConfirmWithin = 60_000;
export const johnnyPresenceTtl = 15_000;
export const johnnySilentAfter = 15 * 60_000;

export function johnnyPhase(
  status: { createdAt: Date; deliveredAt: Date | null; connected: boolean },
  now: number,
) {
  if (status.deliveredAt) return "working";
  return status.connected && now < +status.createdAt + johnnyConfirmWithin ? "received" : "offline";
}
