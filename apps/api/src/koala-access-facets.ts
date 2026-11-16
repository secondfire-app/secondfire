import { ORPCError } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import type { KoalaAccessFacet, PrismaClient } from "@rakazo/db";
import { IsolationError, requireKoalaBotAccess } from "@rakazo/db";
import { koalaComputerRpcGuard } from "./koala-access-computer.js";

/** Resolve indirect identifiers before the original handler reads or mutates their contents. */
export async function koalaAccessFacetGuard(
  db: PrismaClient,
  actor: Actor,
  path: readonly string[],
  input: unknown,
) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return;
  const value = input as Record<string, unknown>;
  const route = path.join("/");
  if (path[0] === "computer" && typeof value.botId === "string")
    await koalaComputerRpcGuard(db, actor, path[1]!, value.botId);
  const facet: KoalaAccessFacet | undefined =
    route === "export/bot"
      ? "full"
      : path[0] === "scratchpad" ||
          (path[0] === "memory" &&
            ["list", "budget", "update", "remove", "exportMarkdown"].includes(path[1]!))
        ? "memory"
        : path[0] === "routines" || path[0] === "koalaChecks"
          ? "activity"
          : undefined;
  if (!facet) return;
  let botId = typeof value.botId === "string" ? value.botId : null;
  if (!botId && typeof value.documentId === "string") {
    const row = await db.memoryDocument.findFirst({
      where: { id: value.documentId, spaceId: actor.spaceId },
      select: { botId: true },
    });
    if (!row) throw new IsolationError();
    botId = row.botId;
  }
  if (!botId && typeof value.itemId === "string") {
    const row = await db.scratchpadItem.findFirst({
      where: { id: value.itemId, spaceId: actor.spaceId },
      select: { botId: true },
    });
    if (!row) throw new IsolationError();
    botId = row.botId;
  }
  if (!botId && typeof value.routineId === "string") {
    const row = await db.routine.findFirst({
      where: { id: value.routineId, spaceId: actor.spaceId },
      select: { botId: true },
    });
    if (!row) throw new ORPCError("NOT_FOUND", { message: new IsolationError().message });
    botId = row.botId;
  }
  if (!botId && typeof value.checkId === "string") {
    const [row] = await db.$queryRaw<
      Array<{ botId: string }>
    >`SELECT "botId" FROM koala_checks WHERE id=${value.checkId} AND "spaceId"=${actor.spaceId}`;
    if (!row) throw new IsolationError();
    botId = row.botId;
  }
  if (!botId && path[0] === "koalaChecks" && typeof value.messageId === "string") {
    const row = await db.message.findFirst({
      where: { id: value.messageId, thread: { spaceId: actor.spaceId } },
      select: { botId: true, thread: { select: { botId: true } } },
    });
    if (!row) throw new IsolationError();
    botId = row.botId ?? row.thread.botId;
  }
  if (botId) await requireKoalaBotAccess(db, actor, botId, facet);
}
