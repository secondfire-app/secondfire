import { ORPCError } from "@orpc/server";
import { koalaJohnnyReviewMayManage, recordSecurityEvent, setKoalaJohnnyReview } from "@rakazo/db";
import {
  isKoalaJohnnyCheckWait,
  koalaJohnnyCheckWaitMessage,
  koalaJohnnyReadChat,
  koalaJohnnyReviewAskNow,
  koalaJohnnyReviewAvailable,
  koalaJohnnyReviewConfirm,
  koalaJohnnyReviewDay,
  koalaJohnnyReviewStatus,
} from "../koala-johnny-review.js";
import type { RouterContext } from "./context.js";

/**
 * Koala fork, Johnny revisore (21/11/2026), experimental: the space switch in Settings → Labs.
 * Every member reads it, because every chat shows the line while it is on; only the owner and the
 * company administrators change it, and each change is in the security log.
 */
export function koalaJohnnyReviewRoutes({ authed, deps }: RouterContext) {
  return {
    koalaJohnnyReview: {
      get: authed.koalaJohnnyReview.get.handler(({ context }) =>
        koalaJohnnyReviewStatus(deps, context.actor),
      ),
      set: authed.koalaJohnnyReview.set.handler(async ({ context, input }) => {
        const actor = context.actor;
        if (!koalaJohnnyReviewAvailable(deps.env))
          throw new ORPCError("NOT_FOUND", { message: "Not available in this installation" });
        if (!(await koalaJohnnyReviewMayManage(deps.prisma, actor)))
          throw new ORPCError("FORBIDDEN", {
            message:
              "Solo il proprietario e gli amministratori possono cambiare la revisione di Johnny.",
          });
        const before = await koalaJohnnyReviewStatus(deps, actor);
        await setKoalaJohnnyReview(deps.prisma, actor, input.enabled);
        if (before.enabled !== input.enabled)
          await recordSecurityEvent({
            type: input.enabled ? "koala.johnny.review.enabled" : "koala.johnny.review.disabled",
            userId: actor.userId,
            spaceId: actor.spaceId,
            metadata: { kind: "space" },
          });
        return koalaJohnnyReviewStatus(deps, actor);
      }),
      check: authed.koalaJohnnyReview.check.handler(async ({ context }) => {
        try {
          await koalaJohnnyReviewAskNow(deps, context.actor, "button");
        } catch (error) {
          if (!isKoalaJohnnyCheckWait(error)) throw error;
          throw new ORPCError("TOO_MANY_REQUESTS", {
            message: koalaJohnnyCheckWaitMessage(error.nextAt),
            data: { nextAt: error.nextAt.toISOString() },
          });
        }
        return koalaJohnnyReviewStatus(deps, context.actor);
      }),
    },
  };
}

/** Johnny's reviewer procedures, inside the koalaJohnny namespace. */
export function koalaJohnnyReviewerHandlers({ authed, deps }: RouterContext) {
  return {
    reviewDay: authed.koalaJohnny.reviewDay.handler(({ context, input }) =>
      koalaJohnnyReviewDay(deps, context.actor, input ?? {}),
    ),
    reviewDelivered: authed.koalaJohnny.reviewDelivered.handler(async ({ context, input }) => ({
      ok: true as const,
      marked: await koalaJohnnyReviewConfirm(deps, context.actor, input),
    })),
    readChat: authed.koalaJohnny.readChat.handler(({ context, input }) =>
      koalaJohnnyReadChat(deps, context.actor, input),
    ),
  };
}
