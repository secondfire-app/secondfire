import type { WindowWatchOutcome, WindowWatchProposal } from "@secondfire/contracts";
import { WindowWatchProposalSchema } from "@secondfire/contracts";
import { z } from "zod";
import { HostScreenError } from "../screens/host-screen.js";

/** Device requests carry a bot id; watching from a phone acts for no bot. */
const WINDOW_WATCH_BOT = "window-watch";
const WINDOW_WATCH_UNAVAILABLE_MESSAGE =
  "Watching a window from your phone isn't available on this computer.";

const base = {
  botId: z.literal(WINDOW_WATCH_BOT),
  runId: z.string().min(1).max(256).optional(),
  /** The Space the phone watches from. The computer refuses any other Space mid-watch. */
  spaceId: z.string().min(1).max(256),
};

export const windowWatchRequests = [
  z.object({ ...base, method: z.literal("windowWatch") }),
  z.object({
    ...base,
    method: z.literal("windowWatchPropose"),
    proposal: WindowWatchProposalSchema,
  }),
  z.object({ ...base, method: z.literal("windowWatchStop") }),
] as const;

type WindowWatchRequest = z.infer<(typeof windowWatchRequests)[number]>;

/** The computer side: it alone decides what is shared and confirms every proposal. */
export interface WindowWatchHost {
  watch(spaceId: string, signal: AbortSignal): AsyncIterable<string>;
  propose(
    spaceId: string,
    proposal: WindowWatchProposal,
    signal: AbortSignal,
  ): Promise<WindowWatchOutcome>;
  stop(spaceId: string): void;
}

let host: WindowWatchHost | undefined;

/** Set once by the desktop app; servers never set it. */
export function setWindowWatchHost(next: WindowWatchHost | undefined) {
  host = next;
}

export async function* dispatchWindowWatch(
  input: WindowWatchRequest,
  signal: AbortSignal,
): AsyncIterable<unknown> {
  if (!host) throw new HostScreenError(WINDOW_WATCH_UNAVAILABLE_MESSAGE);
  switch (input.method) {
    case "windowWatch":
      yield* host.watch(input.spaceId, signal);
      return;
    case "windowWatchPropose":
      yield await host.propose(input.spaceId, input.proposal, signal);
      return;
    case "windowWatchStop":
      host.stop(input.spaceId);
      yield null;
  }
}
