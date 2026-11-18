import type { PrismaClient } from "@rakazo/db";
import {
  issueMessagingLinkCode,
  requireKoalaCompanyManager,
  runAsSystem,
  spaceIsShared,
} from "@rakazo/db";

/** The route already checked ownership; authorization follows the agent's company, not the open tab. */
export function koalaIssueMessagingLinkCode(
  db: PrismaClient,
  request: { userId: string; spaceId: string; botId: string },
  options?: { signal?: AbortSignal },
) {
  return runAsSystem(
    "issue a cross-company chat link after checking its company role",
    async () => {
      await requireKoalaCompanyManager(db, request);
      const issued = await issueMessagingLinkCode(db, request, options);
      return { issued, shared: await spaceIsShared(db, request.spaceId) };
    },
  );
}
