import type { RealtimeVoiceEvent } from "@secondfire/adapter-kit";

/**
 * A voice service can report the same tool call more than once, such as after it resends a
 * response. Only the first one goes on, so its work is done and answered once. Holds for one
 * session: another one numbers its calls afresh.
 */
export function toolCallsOnce(
  onEvent: (event: RealtimeVoiceEvent) => void,
): (event: RealtimeVoiceEvent) => void {
  const taken = new Set<string>();
  return (event) => {
    if (event.type === "tool_call") {
      if (taken.has(event.callId)) return;
      taken.add(event.callId);
    }
    onEvent(event);
  };
}
