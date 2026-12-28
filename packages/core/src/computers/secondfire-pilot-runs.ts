import type { ThreadMessage } from "@secondfire/contracts";
import { pilotCardTexts } from "@secondfire/contracts";
import { ACTIVE_RUN_STATUSES } from "../runs/run-state.js";
import { isToolActivityBlock } from "../runs/tool-activity.js";

type Message = Pick<ThreadMessage, "id" | "runId" | "blocks">;
type Run = { id: string; status: string };

const active = (run?: Run) => ACTIVE_RUN_STATUSES.some((status) => status === run?.status);

/**
 * The message each finished piece of Pilot work ended with, by its run: what Pilot did hangs under
 * it. Every such work starts with its own card, so a chat without one asks the server nothing. A
 * message with only the steps of the work may not be drawn at all.
 */
export function pilotRunEnds(messages: readonly Message[], runs: readonly Run[]) {
  const ends = new Map<string, string>();
  for (const { id, runId, blocks } of messages) {
    if (!runId || active(runs.find((run) => run.id === runId))) continue;
    const started = blocks.some(
      (block) =>
        block.kind === "ask" && block.computerProposal && block.text === pilotCardTexts.job,
    );
    if (started || (ends.has(runId) && blocks.some((block) => !isToolActivityBlock(block))))
      ends.set(runId, id);
  }
  return ends;
}
