import type { KoalaEffectiveAccess } from "@rakazo/contracts";
import { KoalaEffectiveAccessSchema } from "@rakazo/contracts";
import type { PrismaClient } from "./database/client.js";
import type { KoalaAccessScope } from "./koala-access.js";

export type KoalaAccessFacet = "instructions" | "memory" | "activity" | "full";

/** Batch reads still use the canonical resolver; no precedence or boundary union lives here. */
export async function koalaBotAccessMap(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: { userId: string; spaceId?: string },
  ids: readonly string[],
) {
  if (!ids.length) return new Map<string, KoalaEffectiveAccess>();
  const rows = await db.$queryRaw<Array<{ id: string; access: unknown }>>`
    SELECT b.id, a.access FROM koala_effective_bot_access_rows(${scope.userId},${[...ids]}::text[]) a
      JOIN bots b ON b.id=a.bot_id
      WHERE (${scope.spaceId ?? null}::text IS NULL OR b."spaceId"=${scope.spaceId ?? null})`;
  return new Map(rows.map((row) => [row.id, KoalaEffectiveAccessSchema.parse(row.access)]));
}

export async function koalaBotsWithFacet<T extends { id: string }>(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaAccessScope,
  bots: readonly T[],
  facet: KoalaAccessFacet,
): Promise<T[]> {
  return (
    await koalaFilterBotFacet(
      db,
      scope,
      bots.map((bot) => ({ botId: bot.id, bot })),
      facet,
    )
  ).map((row) => row.bot);
}

export async function koalaFilterBotFacet<T extends { botId: string | null }>(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaAccessScope,
  rows: readonly T[],
  facet: KoalaAccessFacet,
): Promise<T[]> {
  const access = await koalaBotAccessMap(db, scope, [
    ...new Set(rows.flatMap((row) => (row.botId ? [row.botId] : []))),
  ]);
  return rows.filter((row) => {
    if (!row.botId) return true;
    const value = access.get(row.botId);
    return (
      value &&
      value.level !== "hidden" &&
      (facet === "full" ? value.level === "full" : value.boundaries[facet])
    );
  });
}
