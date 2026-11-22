import { koalaTakenListNames } from "@rakazo/contracts";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";

/**
 * Koala fork, nome dalla scheda (22/11/2026), asked by the owner: a name Koala proposes for an
 * agent is never one another agent of the space already has. The person may not see every agent
 * of the space, so the names are read narrowly as the system: only the names, of this space, and
 * only the ones of Koala's own list leave here (koalaTakenListNames), the archived agents' too.
 */
export async function koalaTakenAgentNames(
  db: Pick<PrismaClient, "bot">,
  spaceId: string,
): Promise<string[]> {
  const rows = await runAsSystem("nome suggerito: a proposed name is free in the whole space", () =>
    db.bot.findMany({ where: { spaceId }, select: { name: true } }),
  );
  return koalaTakenListNames(rows.map((row) => row.name));
}
