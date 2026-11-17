import type { Prisma } from "./client.js";
import { currentDbContext, runAsSystem, runAsSystemInTransaction } from "./row-security.js";

const REASON = "a person's own payments, whichever agent made them";

/** Payments belong to the person across companies. Agent access hides the rows of agents the
 * reader cannot see (another company, a deleted or hidden agent); their own total, limit and
 * list must still include them. Only the person themselves, or system work on their behalf,
 * reads past the barrier: anyone else keeps the ordinary policies and sees nothing of theirs.
 * A transaction keeps the settings it was opened with, so it switches them for this read.
 */
export function koalaReadOwnPayments<T>(
  userId: string,
  read: () => Promise<T>,
  tx?: Pick<Prisma.TransactionClient, "$queryRaw">,
): Promise<T> {
  const context = currentDbContext();
  if (context?.kind === "tenant" && context.userId !== userId) return read();
  if (!context) return read();
  return tx ? runAsSystemInTransaction(tx, REASON, read) : runAsSystem(REASON, read);
}
