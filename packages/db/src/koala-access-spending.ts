import type { Prisma } from "./client.js";
import { runAsSystem, runAsSystemInTransaction } from "./row-security.js";

const REASON = "a person's own payments counted against their spending limit";

/** The spending limit is one person's across companies. Agent access hides payment rows of
 * agents the reader cannot see (another company, a deleted or hidden agent); the total that
 * guards the limit must still include them. Only the sum leaves this read, never a row.
 * A transaction keeps the settings it was opened with, so it switches them for this read.
 */
export function koalaCountWholeSpending<T>(
  tx: Pick<Prisma.TransactionClient, "$queryRaw"> | undefined,
  read: () => Promise<T>,
): Promise<T> {
  return tx ? runAsSystemInTransaction(tx, REASON, read) : runAsSystem(REASON, read);
}
