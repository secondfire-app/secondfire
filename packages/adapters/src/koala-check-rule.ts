import {
  BOT_MEMORY_MAX_BYTES,
  KOALA_CHECK_MAX_ACTIVE_PER_AGENT,
  MEMORY_INDEX_PATH,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { KoalaCheckRow, KoalaCheckScope, Prisma } from "@rakazo/db";
import { listKoalaChecks } from "@rakazo/db";
import { commitMemoryInTransaction } from "@rakazo/memory";
import { editMemory } from "./memory/memory-tools.js";

/** The line saved in the agent's memory: "Regola: <rule> (detto da <name>, <date>)". */
export function koalaRuleFact(rule: string, name: string, at: Date, timezone: string | null) {
  let date: string;
  try {
    date = new Intl.DateTimeFormat("it-IT", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone: timezone ?? "UTC",
    }).format(at);
  } catch {
    date = new Intl.DateTimeFormat("it-IT", { timeZone: "UTC" }).format(at);
  }
  const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
  return `Regola: ${oneLine(rule)} (detto da ${oneLine(name) || "Persona"}, ${date})`;
}

// Before the fork stored the author's timezone, any local creation date lay between these extremes.
function possibleFacts(row: KoalaCheckRow) {
  const zones =
    row.ruleRemembered == null
      ? ["UTC", "Etc/GMT+12", "Pacific/Kiritimati"]
      : [row.ruleTimezone ?? "UTC"];
  return zones.map((zone) => ({
    zone,
    fact: koalaRuleFact(row.expectedRule, row.createdByName, row.createdAt, zone),
  }));
}

export async function syncKoalaCheckRule(
  tx: Prisma.TransactionClient,
  actor: KoalaCheckScope,
  row: KoalaCheckRow,
  change: { create: true; timezone: string | null } | { next: string | null },
) {
  if (row.ruleRemembered === false) return false;
  const path = MEMORY_INDEX_PATH;
  const existing = await tx.memoryDocument.findFirst({
    where: { spaceId: actor.spaceId, botId: row.botId, scope: "bot", path },
  });
  const original = existing?.content ?? "";
  let base = original;
  let zone: string | null;
  let next: string | null;
  if ("create" in change) {
    zone = change.timezone;
    next = row.expectedRule;
  } else {
    const lines = original.split("\n");
    const match = possibleFacts(row).find((entry) =>
      lines.some((line) => line.trim() === entry.fact),
    );
    if (!match) return false;
    zone = match.zone;
    next = change.next;
    const peers = await listKoalaChecks(tx, actor, row.botId, KOALA_CHECK_MAX_ACTIVE_PER_AGENT);
    const shared = peers.some(
      (peer) =>
        peer.id !== row.id &&
        peer.ruleRemembered !== false &&
        possibleFacts(peer).some((entry) => entry.fact === match.fact),
    );
    if (!shared) {
      lines.splice(
        lines.findIndex((line) => line.trim() === match.fact),
        1,
      );
      base = lines.join("\n");
    }
  }
  const fact = next === null ? "" : koalaRuleFact(next, row.createdByName, row.createdAt, zone);
  const edit = editMemory(
    base,
    fact,
    "",
    Math.max(BOT_MEMORY_MAX_BYTES, Buffer.byteLength(original)),
  );
  const saved = !("error" in edit);
  if (!saved && !("create" in change))
    throw new ClientError(
      "BAD_REQUEST",
      "La memoria è piena. Libera spazio prima di modificare la regola.",
    );
  if ("content" in edit && edit.content !== original) {
    const operationId = `koala-check:${row.id}`;
    await commitMemoryInTransaction(
      tx,
      {
        scope: "bot",
        botId: row.botId,
        path,
        content: edit.content,
        expectedRevision: existing?.revision ?? 0,
      },
      {
        ...actor,
        botId: row.botId,
        operationId,
        traceId: operationId,
        signal: AbortSignal.timeout(10_000),
      },
    );
  }
  if (next !== null)
    await tx.$executeRaw`UPDATE koala_checks SET "ruleRemembered"=${saved},"ruleTimezone"=${zone} WHERE id=${row.id} AND "spaceId"=${actor.spaceId}`;
  return saved;
}
