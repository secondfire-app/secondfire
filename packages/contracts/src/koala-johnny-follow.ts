import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "./ids.js";

/**
 * Koala fork, «Johnny segue questa chat» (22/11/2026), asked by the owner: in a shared chat where
 * Johnny is among the people, whoever opened the chat or an administrator turns this on, and
 * every message of a person there reaches Johnny without «@Johnny».
 */
export const KoalaJohnnyFollowSchema = z.object({
  /** Johnny is turned on here and is among the people of this shared chat. */
  available: z.boolean(),
  follows: z.boolean(),
  canChange: z.boolean(),
});
export type KoalaJohnnyFollow = z.infer<typeof KoalaJohnnyFollowSchema>;

export const koalaJohnnyFollowContract = {
  get: oc.input(z.strictObject({ threadId: Id })).output(KoalaJohnnyFollowSchema),
  set: oc
    .input(z.strictObject({ threadId: Id, enabled: z.boolean() }))
    .output(KoalaJohnnyFollowSchema),
};
