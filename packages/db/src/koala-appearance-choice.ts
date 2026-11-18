import { randomInt } from "node:crypto";
import type { KoalaAppearance } from "@rakazo/contracts";
import { chooseKoalaAppearance, koalaAppearanceForColor } from "@rakazo/contracts";
import { Prisma } from "./database/client.js";
import { runAsSystemInTransaction } from "./database/row-security.js";

const RANDOM_RANGE = 2 ** 32;

/**
 * The look of a new agent. A look the person chose is kept (medium fur only where the color
 * allows it); otherwise the agent gets one that nobody in the company wears yet, while any is
 * left: the one its creation sheet showed (`proposal`) when that is still such a look. One company is one organization: the agents of all its spaces count, archived ones
 * too, and two creations in the same company wait for each other. Call it inside the creation
 * transaction, after the space lock.
 */
export async function koalaAppearanceForNewBot(
  tx: Prisma.TransactionClient,
  organizationId: string,
  color: string,
  chosen?: KoalaAppearance,
  proposal?: KoalaAppearance,
): Promise<KoalaAppearance> {
  if (chosen) return koalaAppearanceForColor(chosen, color);
  await tx.$queryRaw(Prisma.sql`
    SELECT pg_advisory_xact_lock(hashtextextended(${`koala-look:${organizationId}`}, 0))::text AS "lock"
  `);
  // The person creating may not see every space of the company; only looks and colors are read.
  const roster = await runAsSystemInTransaction(
    tx,
    "a new agent's koala is unique in its company",
    () =>
      tx.bot.findMany({
        where: { space: { organizationId } },
        select: { koalaAppearance: true, color: true },
      }),
  );
  return chooseKoalaAppearance(
    roster,
    color,
    () => randomInt(RANDOM_RANGE) / RANDOM_RANGE,
    proposal,
  );
}
