import { useSyncExternalStore } from "react";
import { callVoicePlaying, subscribe } from "../lib/calls/call-session";

/** A caption, ringing or a call in the same chat cannot stand in for incoming sound. */
export function VoiceWave({ runId }: { runId?: string }) {
  const audible = useSyncExternalStore(subscribe, () => callVoicePlaying(runId));
  return audible ? (
    <span className="look-wave" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  ) : null;
}
