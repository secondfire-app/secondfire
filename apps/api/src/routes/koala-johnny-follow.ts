import { ORPCError } from "@orpc/server";
import type { MessageBlock } from "@rakazo/contracts";
import {
  acknowledgeKoalaOfficina,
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
 * The line in the chat that says from when Johnny follows it, or no longer does: everyone who
 * reads the chat finds it among the messages. Never fails the change that it tells.
 */
export async function koalaJohnnyFollowNote(
  deps: RouterContext["deps"],
  spaceId: string,
  threadId: string,
  botId: string | null,
  enabled: boolean,
): Promise<void> {
  const blocks: MessageBlock[] = [
    { kind: "meta", text: enabled ? KOALA_JOHNNY_FOLLOW_NOTE : KOALA_JOHNNY_FOLLOW_OFF_NOTE },
  ];
  try {
    const eventSeq = await deps.prisma.$transaction(async (tx) => {
      const message = await createThreadMessageInTransaction(tx, {
        threadId,
        role: "system",
        blocks,
        ...(botId ? { botId } : {}),
      });
      const event = await appendEventInTransaction(tx, {
        spaceId,
        threadId,
        botId: botId ?? threadId,
        type: "thread.message.created",
        payload: { messageId: message.id, seq: message.seq, role: "system", blocks },
      });
      return event.seq;
    });
    await deps.events.notify(threadId, eventSeq).catch(() => undefined);
  } catch (error) {
    getLogger().error("koala johnny follow note", error);
  }
}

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
        // Koala fork, Officina (23/11/2026): whoever makes a chat a table knows that Johnny reads
        // it (the switch says so): they are not asked «Ho capito» for it. If this cannot be
        // written the change stands, and the person is asked like everyone else.
        if (input.enabled)
          await acknowledgeKoalaOfficina(
            deps.prisma,
            scope(actor),
            input.threadId,
            "creator",
          ).catch((error: unknown) =>
            getLogger().error("koala officina: switch confirmation", error),
          );
        if (saved.changed)
          await koalaJohnnyFollowNote(
            deps,
            actor.spaceId,
            input.threadId,
            saved.botId,
            input.enabled,
          );
        return koalaJohnnyFollowView(deps.prisma, scope(actor), input.threadId);
      }),
    },
  };
}
