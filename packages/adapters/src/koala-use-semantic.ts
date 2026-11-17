import type { AdapterContext, SemanticMemoryProvider } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { koalaUseOrigin } from "@rakazo/db";

/** Reviewed read paths: Hindsight recall/reflect, Supermemory search, Serenity entity recall.
 * Honcho uses peer chat with server-side reasoning; the adapter cannot certify no consolidation.
 * Unknown providers must be reviewed before receiving private questions.
 */
export async function koalaUseSemanticReadAllowed(
  db: PrismaClient,
  context: AdapterContext,
  provider: SemanticMemoryProvider,
) {
  if (!context.runId) return true;
  if (["hindsight", "supermemory", "serenity"].includes(provider.describe().id)) return true;
  return !(await koalaUseOrigin(db, context))?.chatScoped;
}
