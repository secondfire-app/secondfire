import type { Prisma } from "./database/client.js";
import {
  currentDbContext,
  runAsSystem,
  runAsSystemInTransaction,
} from "./database/row-security.js";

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

/** The total that enforces the limit. Whoever asks (the payer's own run, a job, another
 * context), it is always the person's whole spending: a caller that sees fewer rows must never
 * make room for a payment over the limit. Only the sum leaves this read.
 */
export function koalaSumForSpendingLimit<T>(
  read: () => Promise<T>,
  tx?: Pick<Prisma.TransactionClient, "$queryRaw">,
): Promise<T> {
  const reason = "a person's whole spending, to enforce their limit";
  return tx ? runAsSystemInTransaction(tx, reason, read) : runAsSystem(reason, read);
}
