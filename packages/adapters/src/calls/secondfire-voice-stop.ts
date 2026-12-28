import type { RealtimeVoiceSession } from "@secondfire/adapter-kit";
import type { Actor } from "@secondfire/contracts";
import { runAsTenant } from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import { isStopMessage } from "../runs/lifecycle/thread-stop.js";

export type StopVoiceWork = (actor: Actor, botId: string) => Promise<void>;

/** Only an explicit end or the caller's own Stop can cancel computer work. */
export class VoiceStop {
  failure?: Promise<string | undefined>;

  constructor(
    private readonly cancel: () => Promise<void>,
    private readonly close: () => void,
  ) {}

  // Checked inside the send transaction under the same thread lock as Stop.
  claim = async () => !this.failure;

  take(words?: string) {
    if (words !== undefined && !isStopMessage({ text: words })) return false;
    if (!this.failure) {
      this.failure = this.cancel().then(
        () => undefined,
        () => {
          getLogger().warn("Could not confirm live voice Stop");
          return "Could not confirm Stop. Check the chat and press Stop again.";
        },
      );
      this.close();
    }
    return true;
  }
}

/** The Stop of a call with a bot, if its voice asks for one. */
export function voiceStop(
  stop: StopVoiceWork | undefined,
  session: RealtimeVoiceSession | undefined,
  actor: Actor,
  botId: string | undefined,
  close: () => void,
) {
  if (!stop || !session?.stopWorkOnEnd || !botId) return undefined;
  return new VoiceStop(() => runAsTenant(actor, () => stop(actor, botId)), close);
}
