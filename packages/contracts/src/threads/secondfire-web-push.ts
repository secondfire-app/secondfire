import { oc } from "@orpc/contract";
import * as z from "zod";

export const webPushOpen = oc.input(z.object({ id: z.string().length(64) })).output(z.boolean());

const endpoint = z.string().min(1).max(2048);
export const webPush = oc
  .input(
    z.discriminatedUnion("action", [
      z.object({ action: z.literal("status"), endpoint: endpoint.optional() }),
      z.object({
        action: z.literal("enable"),
        endpoint,
        keys: z.object({
          p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
          auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
        }),
      }),
      z.object({ action: z.enum(["disable", "test"]), endpoint }),
    ]),
  )
  .output(
    z.object({
      publicKey: z.string().nullable(),
      active: z.boolean(),
      sent: z.boolean().optional(),
    }),
  );
