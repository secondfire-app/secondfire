import { BOT_COLOR_LIST } from "@rakazo/contracts";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";

/**
 * Koala fork, koala dell'azienda (21/11/2026), decision of the owner: each space has the
 * company's koala, with the sunglasses always on and a color of the agents' palette. The owner
 * and the company administrators choose it; whoever is in the space sees it.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
export type KoalaSpaceScope = { spaceId: string; userId: string };

/** Turquoise until someone chooses. */
export const KOALA_SPACE_DEFAULT_COLOR =
  BOT_COLOR_LIST.find((color) => color.id === "cyan")?.hex ?? "#1CC3B0";
const PALETTE = new Set(BOT_COLOR_LIST.map((color) => color.hex.toUpperCase()));

export class KoalaSpaceLookError extends Error {
  constructor(readonly code: "FORBIDDEN" | "BAD_REQUEST") {
    super(code === "FORBIDDEN" ? "Solo il titolare o un amministratore" : "Colore non valido");
  }
}

/**
 * The koala of every space the person is in, also of other companies (the list of spaces):
 * read narrowly as the system, for this person's own memberships only.
 */
export async function koalaSpaceLooks(
  db: Pick<PrismaClient, "$queryRaw">,
  userId: string,
): Promise<Array<{ spaceId: string; color: string }>> {
  return runAsSystem(
    "koala dell'azienda: the koalas of the person's spaces",
    () =>
      db.$queryRaw<Array<{ spaceId: string; color: string }>>`
      SELECT l."spaceId", l.color FROM koala_space_looks l
        JOIN space_members m ON m."spaceId" = l."spaceId" AND m."userId" = ${userId}
      ORDER BY l."spaceId"`,
  );
}

/** Whether the person may choose the color of this space's koala. */
export async function koalaSpaceLookCanEdit(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaSpaceScope,
) {
  const [row] = await db.$queryRaw<Array<{ ok: boolean }>>`
    SELECT koala_space_look_writable(${scope.spaceId}) AS ok`;
  return Boolean(row?.ok);
}

/** Chooses the color; the database refuses anyone but the owner and the administrators. */
export async function setKoalaSpaceLook(db: Db, scope: KoalaSpaceScope, color: string) {
  const hex = color.toUpperCase();
  if (!PALETTE.has(hex)) throw new KoalaSpaceLookError("BAD_REQUEST");
  if (!(await koalaSpaceLookCanEdit(db, scope))) throw new KoalaSpaceLookError("FORBIDDEN");
  await db.$executeRaw`INSERT INTO koala_space_looks ("spaceId", color, "updatedByUserId")
    VALUES (${scope.spaceId}, ${hex}, ${scope.userId})
    ON CONFLICT ("spaceId") DO UPDATE SET color = EXCLUDED.color,
      "updatedByUserId" = EXCLUDED."updatedByUserId", "updatedAt" = CURRENT_TIMESTAMP`;
  return { color: hex };
}
