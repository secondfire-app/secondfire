import type { RpcInput, RpcOutput } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import {
  ciphertextKeyId,
  contentEncryptionOf,
  decryptText,
  encryptText,
  GUEST_ROLE,
  recordAuditEventInTransaction,
  runAsSystem,
  SpaceOwnerRequiredError,
} from "@secondfire/db";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { decideCheck, displayNumber, openChecks } from "./open-checks.js";
import { destination, unblockNumber } from "./store.js";

type Viewer = { spaceId: string; userId: string };
export async function blockAccess(db: PrismaClient, { spaceId, userId }: Viewer) {
  const row = await db.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId, userId } },
    select: { role: true, member: { select: { role: true } } },
  });
  if (!row || row.member.role.split(",").some((role) => role.trim() === GUEST_ROLE)) return null;
  const roles = row.role.split(",").map((role) => role.trim());
  if (roles.includes("owner") || roles.includes("admin")) return "manage";
  return roles.includes("member") ? "read" : null;
}
export async function showPhoneBlocks(db: PrismaClient, actor: Viewer, enabled: boolean) {
  if (!(await blockAccess(db, actor))) return false;
  if (enabled) return true;
  return runAsSystem(
    "check for existing Space phone blocks",
    async () =>
      (
        await db.$queryRaw<
          unknown[]
        >`SELECT 1 FROM phone_callback_blocks WHERE "spaceId"=${actor.spaceId} UNION ALL SELECT 1 FROM phone_callback_checks WHERE "spaceId"=${actor.spaceId} LIMIT 1`
      ).length > 0,
  );
}
export async function blockedNumbers(
  db: PrismaClient,
  actor: Viewer,
): Promise<RpcOutput<"spaceSettings/blockedNumbers">> {
  const access = await blockAccess(db, actor);
  if (!access) return null;
  const { spaceId } = actor;
  return runAsSystem("list Space phone blocks", async () => {
    const rows = await db.$queryRaw<
      {
        version: string;
        destination: string;
        details: string;
        origin: "caller" | "manual";
        created_at: Date;
      }[]
    >`SELECT destination,details,origin,created_at,version FROM phone_callback_blocks WHERE "spaceId"=${spaceId} AND (${access === "manage"} OR origin='manual' OR "callUserId"=${actor.userId}) ORDER BY created_at DESC,destination`;
    const ring = contentEncryptionOf(db)!.ring;
    return {
      manage: access === "manage",
      spaceName: (
        await db.space.findUniqueOrThrow({ where: { id: spaceId }, select: { name: true } })
      ).name,
      checks: await openChecks(db, actor, access === "manage"),
      rows: await Promise.all(
        rows.map(async (row) => {
          const key = await ring.byId(ciphertextKeyId(row.details)!);
          if (key.spaceId !== spaceId) throw new Error("Mismatched block key");
          const { name, number } = JSON.parse(
            decryptText(
              key,
              {
                table: "phone_callback_blocks",
                column: "details",
                owner: spaceId,
                rowId: row.destination,
              },
              row.details,
            ),
          );
          return {
            name,
            number,
            display: displayNumber(number),
            version: row.version,
            origin: row.origin,
            date: row.created_at.toISOString(),
          };
        }),
      ),
    };
  });
}
export async function changeBlock(
  db: PrismaClient,
  actor: Viewer,
  input: RpcInput<"spaceSettings/changeBlock">,
  events?: Parameters<typeof decideCheck>[3],
): Promise<RpcOutput<"spaceSettings/changeBlock">> {
  if ((await blockAccess(db, actor)) !== "manage") throw new SpaceOwnerRequiredError();
  const { spaceId, userId } = actor;
  return runAsSystem("change Space phone block", async () => {
    if (input.action === "remove")
      return (await unblockNumber(db, spaceId, input.number, userId, input))
        ? "changed"
        : "unchanged";
    if (input.action !== "add") return decideCheck(db, actor, input, events);
    const compact = input.number
      .trim()
      .replace(/^00/, "+")
      .replace(/[ ().-]/g, "");
    if (!compact.startsWith("+")) return "prefix";
    if (!/^\+[1-9]\d{6,14}$/.test(compact)) return "invalid";
    const parsed = parsePhoneNumberFromString(compact, { extract: false });
    if (!parsed?.isValid()) return "invalid";
    const token = await destination(db, spaceId, parsed.number);
    const key = await contentEncryptionOf(db)!.ring.current(spaceId);
    const details = encryptText(
      key,
      { table: "phone_callback_blocks", column: "details", owner: spaceId, rowId: token },
      JSON.stringify({ number: parsed.number, name: input.name?.trim() || null }),
    );
    return db.$transaction(async (tx) => {
      const added =
        await tx.$executeRaw`INSERT INTO phone_callback_blocks("spaceId",destination,details,origin) VALUES (${spaceId},${token},${details},'manual') ON CONFLICT DO NOTHING`;
      if (!added) return "duplicate" as const;
      await recordAuditEventInTransaction(tx, {
        action: "phone.blocked",
        actor: { type: "user", id: userId },
        spaceId,
        metadata: { origin: "manual" },
      });
      return "changed" as const;
    });
  });
}
