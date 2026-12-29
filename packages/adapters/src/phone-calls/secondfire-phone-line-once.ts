import { phoneLineReleaseJob, phoneLineReleaseJobKey } from "@secondfire/adapter-kit";
import { runAsSystem } from "@secondfire/db";
import { bestEffort, getLogger } from "@secondfire/logging";
import { advisoryLock } from "../locks/advisory-lock.js";
import type { PhoneCallServiceDeps, PlaceCallRun } from "./phone-call-service.js";

const PROVIDER_MS = 30_000;
/** Another call's purchase may be waited for, and then a second one made. */
const TURN_MS = 3 * PROVIDER_MS;

type Deps = Pick<PhoneCallServiceDeps, "prisma" | "telephony" | "providerId" | "limits" | "jobs">;

/**
 * Buys the user's line while no other call of theirs can. Whoever waited finds the line that was
 * bought meanwhile. The database frees the lock when the process that holds it is gone.
 */
export async function buyPhoneLineOnce(
  deps: Deps,
  { spaceId, userId }: Pick<PlaceCallRun, "spaceId" | "userId">,
  voiceUrl: string,
): Promise<{ id: string; number: string } | { error: string }> {
  const { prisma, telephony, providerId: provider, limits } = deps;
  const where = { userId_provider: { userId, provider } };
  const select = { id: true, number: true };
  const purchase: { bought?: { externalId: string; number: string } } = {};
  try {
    return await runAsSystem("give a user their phone line", () =>
      prisma.$transaction(
        async (tx) => {
          // A database may close a connection that waits this long for a provider.
          await tx.$executeRaw`SET LOCAL idle_in_transaction_session_timeout = 0`;
          await advisoryLock(tx, "phone-line", `${provider}:${userId}`);
          const existing = await tx.phoneLine.findUnique({ where, select });
          if (existing) return existing;
          if ((await tx.phoneLine.count({ where: { provider } })) >= limits.maxNumbers)
            return { error: "This deployment has no phone numbers left to give out." };
          purchase.bought = await telephony
            .buyNumber({ voiceUrl }, AbortSignal.timeout(PROVIDER_MS))
            .catch((error: unknown) => {
              getLogger().warn("phone_call.buy_number_failed", { error });
              return undefined;
            });
          if (!purchase.bought)
            return { error: "A phone number could not be set up. Try again later." };
          const { externalId, number } = purchase.bought;
          return tx.phoneLine.create({
            data: { spaceId, userId, provider, externalId, number },
            select,
          });
        },
        { timeout: TURN_MS },
      ),
    );
  } catch (error) {
    if (purchase.bought) await giveBack(deps, purchase.bought.externalId);
    // A server of the previous release takes no lock, and an answer to a commit can be lost.
    const line = await runAsSystem("find a user's phone line", () =>
      prisma.phoneLine.findUnique({ where, select }),
    );
    if (line) return line;
    throw error;
  }
}

/** Tries at once, with a job behind it until the provider has taken the number back. */
async function giveBack(deps: Deps, externalId: string) {
  const { jobs, providerId: provider } = deps;
  const job = phoneLineReleaseJob({ provider, externalId }, new Date(Date.now() + 2 * PROVIDER_MS));
  await bestEffort("keep a phone number to give back", jobs.enqueue(job));
  try {
    await releaseUnusedNumber(deps, { provider, externalId });
  } catch (error) {
    return getLogger().error("phone_call.release_failed", { error });
  }
  await bestEffort(
    "forget a phone number that was given back",
    jobs.cancel(phoneLineReleaseJobKey({ provider, externalId })),
  );
}

export type UnusedNumber = { provider: string; externalId: string };

/** Never gives back a number that is on record as someone's line. */
export async function releaseUnusedNumber(
  { prisma, telephony, providerId }: Pick<Deps, "prisma" | "telephony" | "providerId">,
  { provider, externalId }: UnusedNumber,
) {
  if (provider !== providerId) throw new Error("The number belongs to another phone account");
  const line = await runAsSystem("check that a phone number is unused", () =>
    prisma.phoneLine.findUnique({
      where: { provider_externalId: { provider, externalId } },
      select: { id: true },
    }),
  );
  if (!line) await telephony.releaseNumber(externalId, AbortSignal.timeout(PROVIDER_MS));
}
