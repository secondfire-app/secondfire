import { ORPCError } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import {
  koalaJohnnyChatStatus,
  koalaJohnnyIsPerson,
  koalaJohnnyMarkDelivered,
  koalaJohnnySetStatusNote,
  koalaJohnnySettleCase,
  requireKoalaCompanyManager,
} from "@rakazo/db";
import { koalaJohnnyStatusChanged } from "../koala-johnny-status.js";
import type { RouterContext } from "./context.js";

const JOHNNY_OFF = "Johnny is not turned on in this installation.";

/**
 * Koala fork, lo stato di Johnny si vede (22/11/2026): the state of a chat's case, for whoever
 * reads that chat. Where Johnny is turned off there is no case and so no state.
 */
export function koalaJohnnyStatusRoutes({ authed, deps }: RouterContext) {
  return {
    koalaJohnnyStatus: {
      get: authed.koalaJohnnyStatus.get.handler(async ({ context, input }) => {
        if (deps.env.koalaJohnnyEnabled !== true)
          return { status: null, now: new Date().toISOString() };
        const { spaceId, userId } = context.actor;
        const read = await koalaJohnnyChatStatus(deps.prisma, { spaceId, userId }, input.threadId);
        return { status: read.status, now: read.now.toISOString() };
      }),
    },
  };
}

/**
 * What Johnny's own account tells the server about an open case: the bridge handed it over, and
 * the direction's short note. Only an account that already acts as Johnny in the company (it
 * followed the cases or answered one): neither procedure makes anyone Johnny. The database
 * checks the same on every row.
 */
export function koalaJohnnyStatusWriteHandlers({ authed, deps }: RouterContext) {
  const requireJohnny = async (actor: Actor) => {
    if (deps.env.koalaJohnnyEnabled !== true)
      throw new ORPCError("NOT_FOUND", { message: JOHNNY_OFF });
    await requireKoalaCompanyManager(deps.prisma, actor);
    if (!(await koalaJohnnyIsPerson(deps.prisma, actor)))
      throw new ORPCError("FORBIDDEN", {
        message: "Only Johnny's account changes the state of a case.",
      });
  };
  return {
    delivered: authed.koalaJohnny.delivered.handler(async ({ context, input }) => {
      const actor = context.actor;
      await requireJohnny(actor);
      const marked = await koalaJohnnyMarkDelivered(deps.prisma, actor, input.id);
      if (marked.changed) await koalaJohnnyStatusChanged(deps, actor.spaceId, input.id);
      return { ok: true as const, deliveredAt: new Date(marked.deliveredAt).toISOString() };
    }),
    note: authed.koalaJohnny.note.handler(async ({ context, input }) => {
      const actor = context.actor;
      await requireJohnny(actor);
      const saved = await koalaJohnnySetStatusNote(deps.prisma, actor, input);
      await koalaJohnnyStatusChanged(deps, actor.spaceId, input.id);
      return { ok: true as const, note: saved.note };
    }),
    settle: authed.koalaJohnny.settle.handler(async ({ context, input }) => {
      const actor = context.actor;
      await requireJohnny(actor);
      await koalaJohnnySettleCase(deps.prisma, actor, input.id);
      await koalaJohnnyStatusChanged(deps, actor.spaceId, input.id);
      return { ok: true as const };
    }),
  };
}
