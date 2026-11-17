import { randomInt } from "node:crypto";
import type { KoalaAppearance } from "@rakazo/contracts";
import { chooseKoalaAppearance, koalaAppearanceForColor } from "@rakazo/contracts";
import type { Prisma } from "./client.js";

const RANDOM_RANGE = 2 ** 32;

/**
 * The look of a new agent. A look the person chose is kept (medium fur only where the color
 * allows it); otherwise the agent gets one that nobody in the company wears yet, while any is
 * left. Call it under the space creation lock: archived agents count too.
 */
export async function koalaAppearanceForNewBot(
  tx: Prisma.TransactionClient,
  spaceId: string,
  color: string,
  chosen?: KoalaAppearance,
): Promise<KoalaAppearance> {
  if (chosen) return koalaAppearanceForColor(chosen, color);
  const roster = await tx.bot.findMany({
    where: { spaceId },
    select: { koalaAppearance: true, color: true },
  });
  return chooseKoalaAppearance(roster, color, () => randomInt(RANDOM_RANGE) / RANDOM_RANGE);
}
