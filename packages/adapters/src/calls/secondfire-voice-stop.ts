import type { Actor } from "@rakazo/contracts";
import { runAsTenant } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { isStopMessage } from "../runs/lifecycle/thread-stop.js";

export type StopVoiceWork = (
  actor: Actor,
  target: { botId: string; threadId: string },
) => Promise<void>;

/** Only an explicit end or the caller's own Stop can cancel computer work. */
export class VoiceStop {
  private stopped = false;

  constructor(
    private readonly cancel: () => Promise<void>,
    private readonly close: () => void,
  ) {}

  // Checked inside the send transaction under the same thread lock as Stop.
  claim = async () => !this.stopped;

  take(words?: string) {
    if (words !== undefined && !isStopMessage({ text: words })) return false;
    if (!this.stopped) {
      this.stopped = true;
      void bestEffort("live-voice.stop-work", this.cancel());
      this.close();
    }
    return true;
  }
}

export function voiceStop(
  stop: StopVoiceWork,
  actor: Actor,
  target: { botId: string; threadId: string },
  refusal: () => Promise<string | undefined>,
  close: () => void,
) {
  return new VoiceStop(async () => {
    if (await refusal()) return;
    await runAsTenant(actor, () => stop(actor, target));
  }, close);
}
