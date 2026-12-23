import { eventIterator, oc } from "@orpc/contract";
import * as z from "zod";

/** Same JPEG limit the live call applies to frames of a shared window. */
export const WINDOW_WATCH_MAX_FRAME_LENGTH = 700_000;

/** A point on the shared window, as a fraction of its width and height. */
const fraction = z.number().finite().min(0).max(1);

/** What a watching phone may propose. The person at the computer confirms each one. */
export const WindowWatchProposalSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("click"), x: fraction, y: fraction }),
  z.object({
    kind: z.literal("scroll"),
    direction: z.enum(["up", "down"]),
    x: fraction,
    y: fraction,
  }),
]);
export type WindowWatchProposal = z.infer<typeof WindowWatchProposalSchema>;

export const WindowWatchOutcomeSchema = z.enum([
  "applied",
  "declined",
  "cancelled",
  "superseded",
  "stopped",
]);
export type WindowWatchOutcome = z.infer<typeof WindowWatchOutcomeSchema>;

export const WindowWatchEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("frame"), jpeg: z.string().max(WINDOW_WATCH_MAX_FRAME_LENGTH) }),
  z.object({ type: z.literal("heartbeat") }),
]);
export type WindowWatchEvent = z.infer<typeof WindowWatchEventSchema>;

const device = z.object({ deviceId: z.string().min(1).max(64) });

export const secondfireWindowWatchRpc = {
  /** The signed-in person's own connected computers that can share a window. */
  computers: oc.output(
    z.object({ computers: z.array(z.object({ deviceId: z.string(), name: z.string() })) }),
  ),
  /** Frames of the one window shared on that computer, until either side stops. */
  frames: oc.input(device).output(eventIterator(WindowWatchEventSchema)),
  propose: oc
    .input(device.extend({ proposal: WindowWatchProposalSchema }))
    .output(z.object({ outcome: WindowWatchOutcomeSchema })),
  stop: oc.input(device).output(z.object({ stopped: z.literal(true) })),
};
