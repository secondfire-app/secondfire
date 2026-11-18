import type { PrismaClient } from "./database/client.js";
import { koalaVisibleBots } from "./koala-access-visibility.js";

/** Company-side sharing still requires current access to an agent-owned page. */
export async function koalaVisiblePageShares<T extends { page: { botId: string | null } }>(
  db: Pick<PrismaClient, "$queryRaw">,
  userId: string,
  shares: readonly T[],
): Promise<T[]> {
  const bots = shares.flatMap((share) => (share.page.botId ? [{ id: share.page.botId }] : []));
  const visible = new Set((await koalaVisibleBots(db, { userId }, bots)).map((bot) => bot.id));
  return shares.filter((share) => !share.page.botId || visible.has(share.page.botId));
}

/** A consultant's explicit page share never grants access to the agent that wrote it. */
export function koalaConsultantAttribution<
  T extends { page: { bot: unknown; user: { name: string } }; sharedBy: { name: string } },
>(shares: readonly T[], isConsultant: boolean): T[] {
  return shares.map((share) =>
    isConsultant
      ? {
          ...share,
          page: {
            ...share.page,
            bot: null,
            user: { ...share.page.user, name: share.sharedBy.name },
          },
        }
      : share,
  );
}
