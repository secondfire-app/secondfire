import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { koalaCompanyRole } from "./koala-access.js";

/**
 * Koala fork, «Consenti sempre la lettura dei siti web» (21/11/2026): one switch per space.
 * Off by default: a space without a row reads as off. The database decides who reads and writes
 * the row (migration 29990126010000); these functions only shape the queries.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
export type KoalaWebReadingScope = { spaceId: string; userId: string };

export type KoalaWebReading = {
  readAllSites: boolean;
  updatedByUserId: string | null;
  updatedAt: Date | null;
};

const MANAGERS = new Set(["owner", "companyAdmin"]);

/** The owner and the company administrators change it; everyone else only reads it. */
export async function koalaWebReadingMayManage(db: Db, scope: KoalaWebReadingScope) {
  return MANAGERS.has((await koalaCompanyRole(db, scope)) ?? "");
}

export async function getKoalaWebReading(
  db: Db,
  scope: KoalaWebReadingScope,
): Promise<KoalaWebReading> {
  const [row] = await db.$queryRaw<
    Array<{ readAllSites: boolean; updatedByUserId: string | null; updatedAt: Date }>
  >`SELECT "readAllSites", "updatedByUserId", "updatedAt" FROM koala_web_reading_settings
    WHERE "spaceId" = ${scope.spaceId}`;
  return row ?? { readAllSites: false, updatedByUserId: null, updatedAt: null };
}

/** Only the owner and the company administrators turn it on or off, by their own request. */
export async function setKoalaReadAllSites(
  db: Db,
  scope: KoalaWebReadingScope,
  readAllSites: boolean,
): Promise<KoalaWebReading> {
  if (!(await koalaWebReadingMayManage(db, scope)))
    throw new ClientError(
      "FORBIDDEN",
      "Solo il proprietario e gli amministratori possono cambiare la lettura dei siti web.",
    );
  await db.$executeRaw`INSERT INTO koala_web_reading_settings
      ("spaceId", "readAllSites", "updatedByUserId", "updatedAt")
    VALUES (${scope.spaceId}, ${readAllSites}, ${scope.userId}, now())
    ON CONFLICT ("spaceId") DO UPDATE SET "readAllSites" = EXCLUDED."readAllSites",
      "updatedByUserId" = EXCLUDED."updatedByUserId", "updatedAt" = now()`;
  return getKoalaWebReading(db, scope);
}
