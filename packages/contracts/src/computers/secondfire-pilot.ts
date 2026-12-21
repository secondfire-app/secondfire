import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "../ids.js";

/** `admitted` is the server's trial list; `on` is the bot's saved choice inside it. */
const SecondfirePilotSchema = z.object({
  botId: Id,
  admitted: z.boolean(),
  on: z.boolean(),
});

export const secondfirePilotRpc = {
  get: oc.input(z.object({ botId: Id })).output(SecondfirePilotSchema),
  set: oc.input(z.object({ botId: Id, on: z.boolean() })).output(SecondfirePilotSchema),
};
