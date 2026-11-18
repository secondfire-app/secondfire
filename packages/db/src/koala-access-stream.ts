import type { RealtimeFanout } from "@rakazo/adapter-kit";
import type { PrismaClient } from "./database/client.js";
import { currentDbContext } from "./database/row-security.js";
import { koalaRequireVisibleThread } from "./koala-access-visibility.js";

/** Wake a quiet chat on permission changes; check again before releasing each event. */
export async function koalaWatchThreadAccess(
  db: PrismaClient,
  threadId: string,
  realtime: RealtimeFanout | undefined,
  onChange: () => void,
) {
  const context = currentDbContext();
  // Tenant streams carry their identity across iterator advances. System consumers have
  // their own explicit scope; without any scope, the existing database policy denies rows.
  if (context?.kind !== "tenant") {
    return { assertVisible: async () => {}, close: async () => {} };
  }
  const close = await realtime?.subscribe(`koala-access:${context.spaceId}`, onChange);
  return {
    assertVisible: () => koalaRequireVisibleThread(db, context, threadId),
    close: close ?? (async () => {}),
  };
}
