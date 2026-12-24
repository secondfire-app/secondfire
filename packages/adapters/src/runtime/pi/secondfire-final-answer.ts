import type { AssistantMessage } from "@earendil-works/pi-ai";
import { decideWorkContinuation } from "@rakazo/secondfire/work-continuity";
import type { createWorkContinuation } from "./secondfire-work-continuation.js";
import { loadRunWorkItems } from "./secondfire-work-continuation.js";

type OpenWorkInput = Pick<
  Parameters<typeof createWorkContinuation>[0],
  | "trigger"
  | "guest"
  | "threadId"
  | "group"
  | "reserved"
  | "quiet"
  | "scratchpadOffered"
  | "loadItems"
>;

/** Whether open work of this conversation could add a step after an answer. Unknown is a yes. */
export function createOpenWorkCheck({ loadItems, ...input }: OpenWorkInput) {
  return async () => {
    try {
      const decision = decideWorkContinuation({
        ...input,
        items: await loadItems(),
        continuations: 0,
        aborted: false,
        pausePending: false,
        text: "",
        toolNames: [],
      });
      return decision !== null;
    } catch {
      return true;
    }
  };
}

export function createRunOpenWorkCheck(
  input: Omit<OpenWorkInput, "loadItems"> & Parameters<typeof loadRunWorkItems>[0],
) {
  return createOpenWorkCheck({ ...input, loadItems: () => loadRunWorkItems(input) });
}

/**
 * Marks text a live call can say while it is written. A model that announces its final answer
 * has its message settled as `stop` before the text; every other one stays `pending` until the
 * message ends, so its text waits. Open work is read once per message.
 */
export function createFinalAnswerMark(mayReopenAnswer?: () => Promise<boolean>) {
  let checked: { response: number; reopens: Promise<boolean> } | undefined;
  return async (message: AssistantMessage, response = 0): Promise<{ final?: true }> => {
    if (!mayReopenAnswer || message.stopReason !== "stop") return {};
    if (checked?.response !== response) checked = { response, reopens: mayReopenAnswer() };
    return (await checked.reopens) ? {} : { final: true };
  };
}
