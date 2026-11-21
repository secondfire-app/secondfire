import {
  koalaNewsCard,
  koalaNewsGet,
  koalaNewsList,
  koalaNewsMarkRead,
  koalaNewsUnread,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";

/**
 * Koala fork, bacheca «Novità» (21/11/2026): the board every person reads, with their own read
 * marks. Nothing here writes an entry: the operator's command and koalaJohnny/publishNews do.
 */
export function koalaNewsRoutes({ authed, deps }: RouterContext) {
  return {
    koalaNews: {
      list: authed.koalaNews.list.handler(({ input }) =>
        koalaNewsList(deps.prisma, { limit: input?.limit }),
      ),
      unread: authed.koalaNews.unread.handler(async () => ({
        unread: await koalaNewsUnread(deps.prisma),
      })),
      get: authed.koalaNews.get.handler(({ input }) => koalaNewsGet(deps.prisma, input.id)),
      markRead: authed.koalaNews.markRead.handler(async ({ context, input }) => ({
        unread: await koalaNewsMarkRead(deps.prisma, context.actor, input.ids),
      })),
      card: authed.koalaNews.card.handler(async ({ context }) => ({
        entries: await koalaNewsCard(deps.prisma, context.actor),
      })),
    },
  };
}
