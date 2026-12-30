import type { RpcInput, RpcOutput } from "@secondfire/contracts";
import type { PrismaClient, ThreadEvents } from "@secondfire/db";
import { recordAuditEventInTransaction } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { blockForCaller, callbackStore, destination, refreshOutcome } from "./store.js";

type Checks = NonNullable<NonNullable<RpcOutput<"spaceSettings/blockedNumbers">>["checks"]>;
type Decision = Extract<RpcInput<"spaceSettings/changeBlock">, { action: "confirm" | "release" }>;

export const displayNumber = (number: string) =>
  parsePhoneNumberFromString(number)?.formatInternational().replaceAll("-", " ") ?? number;

/**
 * Numbers held back until somebody can tell whether their owner asked not to be called again, one
 * row for each. A member sees those of their own calls. Runs with system access.
 */
export async function openChecks(
  db: PrismaClient,
  { spaceId, userId }: { spaceId: string; userId: string },
  manage: boolean,
): Promise<Checks> {
  const open = await db.$queryRaw<{ call_id: string; destination: string }[]>`
    SELECT call_id,destination FROM phone_callback_checks c WHERE "spaceId"=${spaceId}
      AND NOT EXISTS (SELECT 1 FROM phone_callback_blocks b
        WHERE b."spaceId"=c."spaceId" AND b.destination=c.destination)`;
  if (!open.length) return [];
  const numbers = new Map(open.map((row) => [row.call_id, row.destination]));
  const calls = await db.phoneCall.findMany({
    where: { id: { in: [...numbers.keys()] }, ...(!manage && { userId }) },
    select: { id: true, toNumber: true, toLabel: true, createdAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const latest = new Map<string, Checks[number]>();
  for (const { id, toNumber: number, toLabel, createdAt } of calls) {
    const key = numbers.get(id)!;
    if (latest.has(key)) continue;
    const date = createdAt.toISOString();
    latest.set(key, {
      name: toLabel || null,
      number,
      display: displayNumber(number),
      version: id,
      date,
    });
  }
  return [...latest.values()];
}

/**
 * Blocks a held number or lets it be called again, on the word of whoever may remove a block. It
 * counts for the calls they saw: a later one needs a new decision. Runs with system access.
 */
export async function decideCheck(
  db: PrismaClient,
  { spaceId, userId }: { spaceId: string; userId: string },
  { action, number, version }: Decision,
  events?: Pick<ThreadEvents, "notify">,
): Promise<"changed" | "unchanged"> {
  const token = await destination(db, spaceId, number);
  const decided = await db.$transaction(async (tx) => {
    const held = await tx.$queryRaw<{ call_id: string }[]>`
      SELECT call_id FROM phone_callback_checks
      WHERE "spaceId"=${spaceId} AND destination=${token} FOR UPDATE`;
    const calls = await tx.phoneCall.findMany({
      where: { id: { in: held.map((row) => row.call_id) } },
      select: { id: true, threadId: true, userId: true, toNumber: true, toLabel: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const [last] = calls;
    if (last?.id !== version) return undefined;
    await tx.$executeRaw`
      DELETE FROM phone_callback_checks WHERE "spaceId"=${spaceId} AND destination=${token}`;
    if (action === "confirm") await blockForCaller(db, tx, { ...last, spaceId }, userId);
    else
      await recordAuditEventInTransaction(tx, {
        action: "phone.check_released",
        actor: { type: "user", id: userId },
        spaceId,
        metadata: { origin: "caller" },
      });
    return calls;
  });
  if (!decided) return "unchanged";
  // The reports of those calls no longer ask to read the transcript.
  const change = { kind: action === "confirm" ? "stop" : "checked" } as const;
  for (const call of decided)
    await bestEffort(
      "update the report of a checked call",
      callbackStore(
        db,
        call.id,
        "ended",
      )(change).then(() => events && refreshOutcome({ prisma: db, events }, call)),
    );
  return "changed";
}
