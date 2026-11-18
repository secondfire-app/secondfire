import type { PrismaClient } from "./database/client.js";
import { runAsSystem, runAsSystemInTransaction } from "./database/row-security.js";

/** Origin metadata is system-owned. A run may execute as its tenant after dispatch.
 * Callers must validate the run, resource and current readership before returning content or writing.
 * Keep the privilege limited to the metadata query, preserving the surrounding tenant transaction.
 */
export function koalaUseMetadata<T>(
  db: Pick<PrismaClient, "$queryRaw">,
  action: () => Promise<T>,
): Promise<T> {
  const reason = "validate or persist Koala origin metadata for an authenticated operation";
  // An extended Prisma transaction may still expose $transaction. Inspect the actual
  // connection under the system scope: a tenant transaction keeps its original settings.
  return runAsSystem(reason, async () => {
    const [connection] = await db.$queryRaw<Array<{ enabled: boolean }>>`
      SELECT app_rls_bypass() AS enabled /* koala_use_metadata_context */`;
    return connection?.enabled === true ? action() : runAsSystemInTransaction(db, reason, action);
  });
}
