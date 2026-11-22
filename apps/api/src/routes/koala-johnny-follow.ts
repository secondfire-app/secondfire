import { ORPCError } from "@orpc/server";
import type { MessageBlock } from "@rakazo/contracts";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  KOALA_JOHNNY_FOLLOW_NOTE,
  KOALA_JOHNNY_FOLLOW_OFF_NOTE,
  koalaJohnnyFollowView,
  setKoalaJohnnyFollow,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { RouterContext } from "./context.js";

const OFF = { available: false, follows: false, canChange: false };

/**
 * Koala fork, «Johnny segue questa chat» (22/11/2026): the option of one chat. Whoever reads the
 * chat sees it; whoever opened the chat, the owner or an administrator changes it. Only where
 * Johnny is turned on (KOALA_JOHNNY_ENABLED) and is among the people of the chat.
 */
export function koalaJohnnyFollowRoutes({ authed, deps }: RouterContext) {
  const api = authed.koalaJohnnyFollow;
  const scope = (actor: { spaceId: string; userId: string }) => ({
    spaceId: actor.spaceId,
    userId: actor.userId,
  });
  return {
    koalaJohnnyFollow: {
      get: api.get.handler(async ({ context, input }) => {
        if (deps.env.koalaJohnnyEnabled !== true) return OFF;
        return koalaJohnnyFollowView(deps.prisma, scope(context.actor), input.threadId);
      }),
      set: api.set.handler(async ({ context, input }) => {
        if (deps.env.koalaJohnnyEnabled !== true)
          throw new ORPCError("NOT_FOUND", {
            message: "Johnny is not turned on in this installation.",
          });
        const actor = context.actor;
        const saved = await setKoalaJohnnyFollow(deps.prisma, scope(actor), input);
        if (saved.changed) {
          // A line in the chat says it, so everyone who reads it knows from when.
          const blocks: MessageBlock[] = [
            {
              kind: "meta",
              text: input.enabled ? KOALA_JOHNNY_FOLLOW_NOTE : KOALA_JOHNNY_FOLLOW_OFF_NOTE,
            },
          ];
          try {
            const eventSeq = await deps.prisma.$transaction(async (tx) => {
              const message = await createThreadMessageInTransaction(tx, {
                threadId: input.threadId,
                role: "system",
                blocks,
                ...(saved.botId ? { botId: saved.botId } : {}),
              });
              const event = await appendEventInTransaction(tx, {
                spaceId: actor.spaceId,
                threadId: input.threadId,
                botId: saved.botId ?? input.threadId,
                type: "thread.message.created",
                payload: { messageId: message.id, seq: message.seq, role: "system", blocks },
              });
              return event.seq;
            });
            await deps.events.notify(input.threadId, eventSeq).catch(() => undefined);
          } catch (error) {
            getLogger().error("koala johnny follow note", error);
          }
        }
        return koalaJohnnyFollowView(deps.prisma, scope(actor), input.threadId);
      }),
    },
  };
}
