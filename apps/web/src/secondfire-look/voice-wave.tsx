import { useSyncExternalStore } from "react";
import { callVoicePlaying, subscribe } from "../lib/calls/call-session";

/** An answered external call or audio in this exact chat session. Never infer either from text. */
export function VoiceWave({ runId, connected }: { runId?: string; connected?: boolean }) {
  const audible = useSyncExternalStore(subscribe, () => callVoicePlaying(runId));
  return (connected ?? audible) ? (
    <span className="look-wave" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  ) : null;
}
