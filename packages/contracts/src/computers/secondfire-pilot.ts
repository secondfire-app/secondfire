import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "../ids.js";
import { chatTarget } from "../threads/thread-send.js";
import { PilotStopSchema } from "./secondfire-engine.js";

/**
 * A bot's Pilot, for whoever manages the bot. `admitted`: this installation offers Pilot.
 * `ownComputer`: the bot has the private computer Pilot needs. `on`: the saved choice.
 * `working`: a Pilot task is in progress. `unconfirmedComputerId`: the computer never proved a
 * Stop, so only a restart settles it.
 */
const SecondfirePilotSchema = z.object({
  botId: Id,
  admitted: z.boolean(),
  ownComputer: z.boolean(),
  on: z.boolean(),
  working: z.boolean(),
  unconfirmedComputerId: Id.nullable(),
});
export type SecondfirePilot = z.infer<typeof SecondfirePilotSchema>;

/** Pilot in one chat, for whoever can stop its work. `unconfirmed`: its bots to restart. */
const SecondfireChatPilotSchema = z.object({
  working: z.boolean(),
  unconfirmed: z.array(z.object({ botId: Id, name: z.string(), computerId: Id })),
});

export const secondfirePilotRpc = {
  get: oc.input(z.object({ botId: Id })).output(SecondfirePilotSchema),
  chat: oc.input(chatTarget).output(SecondfireChatPilotSchema),
  /** Turning Pilot off stops its work; `stop` is what the computer answered. */
  set: oc
    .input(z.object({ botId: Id, on: z.boolean() }))
    .output(SecondfirePilotSchema.extend({ stop: PilotStopSchema.optional() })),
};
