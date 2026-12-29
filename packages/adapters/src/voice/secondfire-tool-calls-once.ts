import { isDeepStrictEqual } from "node:util";
import type { RealtimeVoiceEvent, RealtimeVoiceSession } from "@secondfire/adapter-kit";
import { getLogger } from "@secondfire/logging";
import { TOOL_CALL_REPLIES } from "./secondfire-tool-calls-once.prompt.js";

type ToolCall = Pick<
  Extract<RealtimeVoiceEvent, { type: "tool_call" }>,
  "callId" | "name" | "arguments"
>;

/** What the model was told of a call, a failure included. */
interface ToolOutcome {
  output: string;
  respond: boolean;
}

type ToolCallState =
  /** Not seen before, so it is to be done. */
  | { is: "new" }
  /** Reported again while the first is at work, whose outcome answers both. */
  | { is: "working" }
  /** Reported again after its outcome. */
  | { is: "done"; outcome: ToolOutcome }
  /** The id of another tool or other arguments: neither is known to be the right one. */
  | { is: "conflict"; outcome?: ToolOutcome };

/**
 * The tool calls of one voice session. A service can report one more than once, such as after it
 * resends a response, and an action must not run twice for that. Whoever takes calls asks here
 * first, before it does or waits for anything. Another session numbers its calls afresh.
 */
export class ToolCallLog {
  private readonly calls = new Map<string, ToolCall & { outcome?: ToolOutcome }>();

  /** Says what this call is, and remembers a new one. Without an id every call is new. */
  take({ callId, name, arguments: args }: ToolCall): ToolCallState {
    if (!callId) return { is: "new" };
    const first = this.calls.get(callId);
    if (!first) {
      this.calls.set(callId, { callId, name, arguments: args });
      return { is: "new" };
    }
    const { outcome } = first;
    if (first.name !== name || !sameArguments(first.arguments, args))
      return { is: "conflict", outcome };
    return outcome ? { is: "done", outcome } : { is: "working" };
  }

  /** The model was told this. A call has one outcome, and what comes later is news. */
  answered(callId: string, output: string, respond: boolean): void {
    const call = this.calls.get(callId);
    if (call) call.outcome ??= { output, respond };
  }

  /** Whether the model still has to be told how it ended. Without an id nobody can say. */
  open(callId: string): boolean {
    const call = this.calls.get(callId);
    return !callId || (!!call && !call.outcome);
  }
}

/**
 * Lets only new tool calls through. A repeated one gets the outcome of the first where the
 * session waits for it again; elsewhere that would make the model say it twice.
 */
export function toolCallsOnce(
  log: ToolCallLog,
  session: () => RealtimeVoiceSession | undefined,
  onEvent: (event: RealtimeVoiceEvent) => void,
): (event: RealtimeVoiceEvent) => void {
  return (event) => {
    const call = event.type === "tool_call" ? log.take(event) : undefined;
    if (event.type !== "tool_call" || !call || call.is === "new") return onEvent(event);
    if (call.is === "conflict")
      getLogger().warn("voice tool call reuses an id for another request", { tool: event.name });
    const voice = session();
    // While the first is at work, an answer to this id would be taken for its own.
    if (call.is === "working" || !call.outcome || !voice?.awaitsRepeatedCalls) return;
    const { output, respond } =
      call.is === "done" ? call.outcome : { output: TOOL_CALL_REPLIES.conflict, respond: true };
    voice.toolResult(event.callId, output, respond);
  };
}

function sameArguments(one: string, other: string): boolean {
  if (one === other) return true;
  try {
    return isDeepStrictEqual(JSON.parse(one), JSON.parse(other));
  } catch {
    return false;
  }
}
