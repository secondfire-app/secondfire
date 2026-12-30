import { randomUUID } from "node:crypto";
import {
  NoNumberBoughtError,
  phoneLinePurchaseJob,
  phoneLinePurchaseJobKey,
  RetryJobLaterError,
} from "@secondfire/adapter-kit";
import { retry } from "@secondfire/core";
import type { HeldLease, Prisma } from "@secondfire/db";
import { assertLeaseHeld, LeaseHeldError, runAsSystem, withLease } from "@secondfire/db";
import { bestEffort, getLogger } from "@secondfire/logging";
import { advisoryLock } from "../locks/advisory-lock.js";
import type { PhoneCallServiceDeps, PlaceCallRun } from "./phone-call-service.js";

const PROVIDER_MS = 30_000;
const LEASE_MS = 30_000;
/** Another call's purchase may be waited for. */
const TURN_MS = 3 * PROVIDER_MS;
/** Longer than any request can still be under way at the provider. */
const SETTLED_MS = 10 * 60_000;
const NEXT_LOOK_MS = 2 * 60_000;
/** A purchase that nobody could settle for this long needs a person. */
const GIVE_UP_MS = 7 * 24 * 60 * 60_000;

const NOT_BOUGHT = { error: "A phone number could not be set up. Try again later." };
const UNCLEAR = {
  error:
    "A phone number may already have been bought and the provider has not confirmed it yet. No other number is bought meanwhile. Try again in a few minutes. If it happens again, tell whoever runs the server.",
};

type Deps = Pick<PhoneCallServiceDeps, "prisma" | "telephony" | "providerId" | "limits" | "jobs">;
type Line = { id: string; number: string };
type Bought = { externalId: string; number: string };
/** One purchase, on record from before the provider is asked until it is known what became of it. */
type Attempt = {
  id: string;
  userId: string;
  spaceId: string;
  startedAt: Date;
  /** What the provider answered to this very purchase. */
  bought?: Bought;
  givingBack: boolean;
};

/** The provider keeps this with the number, so a purchase can be found without its answer. */
const nameOf = ({ id }: Pick<Attempt, "id">) => `Secondfire ${id}`;

/**
 * Buys the user's line, and never a second one. The attempt is on record before the provider is
 * asked. While one is open nothing else is bought: the provider is asked what became of it, and
 * the number it names is recorded or given back. Whoever waited finds the line on record.
 */
export async function buyPhoneLineOnce(
  deps: Deps,
  { spaceId, userId }: Pick<PlaceCallRun, "spaceId" | "userId">,
  voiceUrl: string,
): Promise<Line | { error: string }> {
  return retry(
    () =>
      whileAlone(deps, userId, async (lease) => {
        for (;;) {
          const begun = await begin(deps, { spaceId, userId }, lease);
          if (!("attempt" in begun)) return begun;
          const { attempt } = begun;
          if (begun.fresh) return purchase(deps, attempt, voiceUrl, lease);
          // The number goes to the Space that calls now. The one it was bought for may be gone.
          const settled = await settle(deps, { ...attempt, spaceId }, lease);
          if (settled === "unclear") return UNCLEAR;
          if (settled !== "nothing") return settled;
        }
      }),
    {
      attempts: 1 + TURN_MS / 250,
      delayMs: 250,
      retryable: (error) => error instanceof LeaseHeldError,
    },
  );
}

type OpenPurchase = { provider: string; attemptId: string };

/** What the phone call service runs for a purchase job. */
export const purchaseSettler = (deps: () => Deps) => (open: OpenPurchase) =>
  settlePhonePurchase(deps(), open);

/** The job behind every attempt: a stopped server or a lost answer still ends in one line or none. */
export async function settlePhonePurchase(deps: Deps, { provider, attemptId }: OpenPurchase) {
  if (provider !== deps.providerId) throw new Error("The number belongs to another phone account");
  const later = new RetryJobLaterError(NEXT_LOOK_MS);
  const owner = await runAsSystem("find whose phone number was being bought", () =>
    readAttempt(deps, { id: attemptId }),
  );
  if (!owner) return;
  try {
    await whileAlone(deps, owner.userId, async (lease) => {
      const attempt = await runAsSystem("read a phone number purchase", () =>
        readAttempt(deps, { id: attemptId }),
      );
      if (!attempt || (await settle(deps, attempt, lease)) !== "unclear") return;
      if (Date.now() - attempt.startedAt.getTime() < GIVE_UP_MS) throw later;
      getLogger().error("phone_line.purchase_needs_a_person", { name: nameOf(attempt) });
    });
  } catch (error) {
    throw error instanceof LeaseHeldError ? later : error;
  }
}

function whileAlone<T>(deps: Deps, userId: string, work: (lease: HeldLease) => Promise<T>) {
  const key = `phone-line:${deps.providerId}:${userId}`;
  return withLease(deps.prisma, key, { ttlMs: LEASE_MS }, work);
}

type Row = {
  id: string;
  userId: string;
  spaceId: string;
  started_at: Date;
  externalId: string | null;
  number: string | null;
  giving_back: boolean;
};

async function readAttempt(
  {
    prisma,
    providerId,
  }: Pick<Deps, "providerId"> & {
    prisma: Pick<Prisma.TransactionClient, "$queryRaw">;
  },
  { id = null, userId = null }: { id?: string | null; userId?: string | null },
): Promise<Attempt | undefined> {
  const [row] = await prisma.$queryRaw<Row[]>`
    SELECT id,"userId","spaceId",started_at,"externalId",number,giving_back
    FROM phone_line_purchases
    WHERE provider=${providerId} AND (id=${id}::uuid OR "userId"=${userId})`;
  if (!row) return undefined;
  const { externalId, number } = row;
  return {
    id: row.id,
    userId: row.userId,
    spaceId: row.spaceId,
    startedAt: row.started_at,
    givingBack: row.giving_back,
    ...(externalId && number && { bought: { externalId, number } }),
  };
}

function lineOf(
  prisma: Pick<Prisma.TransactionClient, "phoneLine">,
  provider: string,
  userId: string,
): Promise<Line | null> {
  return runAsSystem("find a user's phone line", () =>
    prisma.phoneLine.findUnique({
      where: { userId_provider: { userId, provider } },
      select: { id: true, number: true },
    }),
  );
}

/** The line on record, the open attempt, or a new one that holds a place under the limit. */
function begin(
  { prisma, providerId: provider, limits, jobs }: Deps,
  { spaceId, userId }: { spaceId: string; userId: string },
  lease: HeldLease,
): Promise<Line | { error: string } | { attempt: Attempt; fresh: boolean }> {
  return runAsSystem("record a phone number purchase before it is made", () =>
    prisma.$transaction(async (tx) => {
      // Everyone's purchases take turns here, for as long as it takes to count them.
      await advisoryLock(tx, "phone-line", provider);
      await assertLeaseHeld(tx, lease);
      const line = await lineOf(tx, provider, userId);
      if (line) return line;
      const open = await readAttempt({ prisma: tx, providerId: provider }, { userId });
      if (open) return { attempt: open, fresh: false };
      const [{ count: buying } = { count: 0 }] = await tx.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS count FROM phone_line_purchases WHERE provider=${provider}`;
      if ((await tx.phoneLine.count({ where: { provider } })) + buying >= limits.maxNumbers)
        return { error: "This deployment has no phone numbers left to give out." };
      const attempt = {
        id: randomUUID(),
        userId,
        spaceId,
        startedAt: new Date(),
        givingBack: false,
      };
      await tx.$executeRaw`
        INSERT INTO phone_line_purchases ("userId",provider,id,"spaceId",started_at)
        VALUES (${userId},${provider},${attempt.id}::uuid,${spaceId},${attempt.startedAt})`;
      await jobs.enqueueIn(
        tx,
        phoneLinePurchaseJob(
          { provider, attemptId: attempt.id },
          new Date(Date.now() + 2 * PROVIDER_MS),
        ),
      );
      return { attempt, fresh: true };
    }),
  );
}

async function purchase(deps: Deps, attempt: Attempt, voiceUrl: string, lease: HeldLease) {
  try {
    attempt.bought = await deps.telephony.buyNumber(
      { voiceUrl, name: nameOf(attempt) },
      AbortSignal.timeout(PROVIDER_MS),
    );
  } catch (error) {
    getLogger().warn("phone_call.buy_number_failed", { error });
    if (error instanceof NoNumberBoughtError) {
      await forget(deps, attempt);
      return NOT_BOUGHT;
    }
  }
  if (attempt.bought) await remember(deps, attempt.id, attempt.bought);
  const settled = await settle(deps, attempt, lease);
  if (settled === "unclear") return UNCLEAR;
  if (settled !== "nothing") return settled;
  // A server of an earlier release may have given them a line meanwhile.
  return (await lineOf(deps.prisma, deps.providerId, attempt.userId)) ?? NOT_BOUGHT;
}

/** Whoever looks later need not ask the provider. Nothing depends on it: its name leads there too. */
function remember({ prisma }: Deps, id: string, { externalId, number }: Bought) {
  return bestEffort(
    "record a phone number that was bought",
    runAsSystem(
      "record a phone number that was bought",
      () =>
        prisma.$executeRaw`
        UPDATE phone_line_purchases SET "externalId"=${externalId},number=${number}
        WHERE id=${id}::uuid`,
    ),
  );
}

/** Makes the number a line or gives it back. `nothing` was bought, or it cannot be told yet. */
async function settle(
  deps: Deps,
  attempt: Attempt,
  lease: HeldLease,
): Promise<Line | "nothing" | "unclear"> {
  if (attempt.givingBack) return giveBack(deps, attempt, lease);
  const bought = attempt.bought ?? (await look(deps, attempt));
  if (!bought) {
    if (Date.now() - attempt.startedAt.getTime() < SETTLED_MS) return "unclear";
    await forget(deps, attempt);
    return "nothing";
  }
  if (bought === "unclear") return bought;
  const line = await record(deps, attempt, bought, lease);
  if (line) return line;
  // A name can be copied. Only a number the provider gave us in its answer is certainly ours.
  if (attempt.bought) return giveBack(deps, attempt, lease);
  getLogger().error("phone_line.number_without_an_owner", { name: nameOf(attempt) });
  return "unclear";
}

async function look(
  { telephony }: Deps,
  attempt: Attempt,
): Promise<Bought | "unclear" | undefined> {
  try {
    const found = await telephony.numbersNamed(nameOf(attempt), AbortSignal.timeout(PROVIDER_MS));
    if (found.length < 2) return found[0];
    getLogger().error("phone_line.numbers_with_one_name", { name: nameOf(attempt) });
  } catch (error) {
    getLogger().error("phone_line.purchase_unknown", { name: nameOf(attempt), error });
  }
  return "unclear";
}

/** The attempt becomes the line in one step. Undefined when nobody can have this number. */
function record(
  { prisma, providerId: provider, jobs }: Deps,
  { id, userId, spaceId }: Attempt,
  { externalId, number }: Bought,
  lease: HeldLease,
): Promise<Line | undefined> {
  return runAsSystem("give a user their phone line", () =>
    prisma.$transaction(async (tx) => {
      await assertLeaseHeld(tx, lease);
      const taken = await tx.phoneLine.count({
        where: { provider, OR: [{ userId }, { externalId }] },
      });
      const [space, user] = [
        await tx.space.count({ where: { id: spaceId } }),
        await tx.user.count({ where: { id: userId } }),
      ];
      if (taken || !space || !user) return undefined;
      const line = await tx.phoneLine.create({
        data: { spaceId, userId, provider, externalId, number },
        select: { id: true, number: true },
      });
      await forgetIn(tx, jobs, id);
      return line;
    }),
  );
}

/** Nothing is bought for this person until the provider has taken the number back. */
async function giveBack(
  deps: Deps,
  attempt: Attempt,
  lease: HeldLease,
): Promise<"nothing" | "unclear"> {
  const { prisma, telephony, providerId: provider } = deps;
  const { externalId } = attempt.bought!;
  const unused = await runAsSystem("decide to give a phone number back", () =>
    prisma.$transaction(async (tx) => {
      await assertLeaseHeld(tx, lease);
      if (await tx.phoneLine.count({ where: { provider, externalId } })) return false;
      await tx.$executeRaw`
        UPDATE phone_line_purchases
        SET giving_back=true,"externalId"=${externalId},number=${attempt.bought!.number}
        WHERE id=${attempt.id}::uuid`;
      return true;
    }),
  );
  if (unused) {
    try {
      await telephony.releaseNumber(externalId, AbortSignal.timeout(PROVIDER_MS));
    } catch (error) {
      getLogger().error("phone_call.release_failed", { error });
      return "unclear";
    }
  }
  await forget(deps, attempt);
  return "nothing";
}

function forget({ prisma, jobs }: Deps, { id }: Attempt) {
  return runAsSystem("forget a settled phone number purchase", () =>
    prisma.$transaction((tx) => forgetIn(tx, jobs, id)),
  );
}

async function forgetIn(tx: Prisma.TransactionClient, jobs: Deps["jobs"], id: string) {
  await tx.$executeRaw`DELETE FROM phone_line_purchases WHERE id=${id}::uuid`;
  await jobs.cancelIn(tx, phoneLinePurchaseJobKey(id));
}
