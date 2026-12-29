import { runAsSystem } from "@secondfire/db";
import type { PhoneCallServiceDeps, PlaceCallRun } from "./phone-call-service.js";
import { buyPhoneLineOnce } from "./secondfire-phone-line-once.js"; // SECONDFIRE: phone-line-once

export { releaseUnusedNumber, type UnusedNumber } from "./secondfire-phone-line-once.js"; // SECONDFIRE: phone-line-once

/** The user's line, bought on their first call. */
export async function userPhoneLine(
  deps: Pick<PhoneCallServiceDeps, "prisma" | "telephony" | "providerId" | "limits" | "jobs">, // SECONDFIRE: phone-line-once
  run: Pick<PlaceCallRun, "spaceId" | "userId">,
  voiceUrl: string,
): Promise<{ id: string; number: string } | { error: string }> {
  const where = { userId_provider: { userId: run.userId, provider: deps.providerId } };
  const existing = await runAsSystem("find a user's phone line", () =>
    deps.prisma.phoneLine.findUnique({ where, select: { id: true, number: true } }),
  );
  if (existing) return existing;
  return buyPhoneLineOnce(deps, run, voiceUrl); // SECONDFIRE: phone-line-once
}
