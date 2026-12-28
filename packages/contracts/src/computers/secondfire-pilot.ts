import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "../ids.js";
import { chatTarget } from "../threads/thread-send.js";
import { PilotStopSchema } from "./secondfire-engine.js";

/**
 * Who receives the bot's screen: the service behind a model the bot can run on. `nameId` is the
 * catalog id of a name the app translates. `backup`: only when the first choice is unavailable.
 * `told`: someone who manages the bot accepted it when they turned Pilot on.
 */
const PilotReceiverSchema = z.object({
  key: z.string(),
  name: z.string(),
  nameId: z.string().optional(),
  backup: z.boolean(),
  told: z.boolean(),
});
export type PilotReceiver = z.infer<typeof PilotReceiverSchema>;

/**
 * A bot's Pilot, for whoever manages the bot. `admitted`: this installation offers Pilot.
 * `ownComputer`: the bot has the private computer Pilot needs. `on`: the saved choice.
 * `working`: a Pilot task is in progress. `unconfirmedComputerId`: the computer never proved a
 * Stop, so only a restart settles it. `receivers`: from the saved models.
 */
const SecondfirePilotSchema = z.object({
  botId: Id,
  admitted: z.boolean(),
  ownComputer: z.boolean(),
  on: z.boolean(),
  working: z.boolean(),
  unconfirmedComputerId: Id.nullable(),
  receivers: z.array(PilotReceiverSchema),
});
export type SecondfirePilot = z.infer<typeof SecondfirePilotSchema>;

/**
 * Pilot in one chat, for whoever can stop its work. `unconfirmed`: its bots to restart.
 * `untold`: its bots whose next Pilot task waits until someone who manages the bot accepts who
 * receives the screen; `manager` is whether the caller can.
 */
const SecondfireChatPilotSchema = z.object({
  working: z.boolean(),
  unconfirmed: z.array(z.object({ botId: Id, name: z.string(), computerId: Id })),
  untold: z.array(
    z.object({
      botId: Id,
      name: z.string(),
      manager: z.boolean(),
      receivers: z.array(PilotReceiverSchema),
    }),
  ),
});
export type SecondfireChatPilot = z.infer<typeof SecondfireChatPilotSchema>;

/** One line of what Pilot did: never what was written, only the name of the control. */
export const PilotHistoryEntrySchema = z.object({
  id: Id,
  runId: Id,
  at: z.string(),
  site: z.string(),
  /**
   * `closed`: a page Pilot closed as the work ended. `dropped`: what that site had left to send later went with it.
   * An app or a server of the version before refuses the whole list for a word it does not know: say something new
   * with a field beside words that are here.
   */
  action: z.enum([
    "job",
    "site",
    "open",
    "click",
    "press",
    "type",
    "scroll",
    "login",
    "send",
    "closed",
    "dropped",
  ]),
  control: z.string(),
  /** The person had the browser to themselves. With `open`, which is what an older app shows. */
  byPerson: z.literal(true).optional(),
  /** With `open`: the page was not all there when the time for it was over. That says nothing of a stop. */
  slow: z.literal(true).optional(),
  /**
   * `allowed`: a yes nothing was done with yet. `started`: happening now. `done`: the page got
   * the gesture, and nothing more is known. `held`: stopped before it left the computer. `asked`: a
   * person was asked before anything was pressed. `skipped`: nothing was pressed, or the site
   * answered a login with an error. `uncertain`: nobody knows whether it left. `halfway`: the
   * message left, and what the page wanted to send next was stopped, so nobody knows what the site made of it.
   * `sent`: the message of the card left once and the site took it. `answered`: the same for a request
   * that waited for its yes. `stopped`: the page got the gesture and wanted to send something more, which was stopped.
   * `opened`: a link opened its page, and only what that page wanted to send by itself was stopped.
   * `expired` and `moved`: a request that waited surely did not leave, since nobody answered or its page changed.
   */
  result: z.enum([
    "allowed",
    "refused",
    "started",
    "done",
    "held",
    "asked",
    "skipped",
    "uncertain",
    "halfway",
    "sent",
    "answered",
    "stopped",
    "opened",
    "expired",
    "moved",
  ]),
  /**
   * With `login` and `skipped`, which is what an older app shows: «Always allow» for it ended, because in two jobs in a
   * row nobody could tell whether the login had got in.
   */
  yesEnded: z.literal(true).optional(),
  /** The yes it had: the one that started the work, one of its own, or a standing one. */
  consent: z.enum(["job", "step", "always"]),
  confirmedBy: z.string().nullable(),
  confirmedAt: z.string(),
});
export type PilotHistoryEntry = z.infer<typeof PilotHistoryEntrySchema>;

export const secondfirePilotRpc = {
  get: oc.input(z.object({ botId: Id })).output(SecondfirePilotSchema),
  chat: oc.input(chatTarget).output(SecondfireChatPilotSchema),
  /** How a Stop whose answer was lost ended, by its `stopId`; null when it never arrived. */
  stopped: oc.input(chatTarget.safeExtend({ stopId: z.uuid() })).output(PilotStopSchema.nullable()),
  /** What Pilot did in one run of this conversation, in order, for whoever can read it. */
  history: oc.input(chatTarget.safeExtend({ runId: Id })).output(z.array(PilotHistoryEntrySchema)),
  /** The sites that still know Pilot from an earlier job of this bot with the person who asks. */
  signIns: oc.input(z.object({ botId: Id })).output(z.array(z.object({ site: z.string() }))),
  /** Takes a site out of them. What a job that is going on now knows of it is not kept either. */
  leave: oc
    .input(z.object({ botId: Id, site: z.string().max(200) }))
    .output(z.object({ ok: z.literal(true) })),
  /**
   * `receivers`: the keys the person was shown and accepted; refused when the saved models reach
   * anyone else nobody accepted before. Turning Pilot off stops its work; `stop` is what
   * the computer answered.
   */
  set: oc
    .input(
      z.object({
        botId: Id,
        on: z.boolean(),
        receivers: z.array(z.string().max(100)).max(50).optional(),
      }),
    )
    .output(SecondfirePilotSchema.extend({ stop: PilotStopSchema.optional() })),
};
