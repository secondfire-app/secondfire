import type { RealtimeFanout } from "@rakazo/adapter-kit";
import { isSecondfirePilot } from "@rakazo/core";
import { spaceChangesTopic, threadTopic } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";

/** Audio held while one recheck runs; a check takes milliseconds, so this is never reached. */
const MAX_HELD = 500;

export type LevelGuard = (forward: (payload: string) => void) => (payload: string) => void;

/**
 * A call reaches an outside voice provider, so a chat that becomes Reserved mid-call must stop
 * sending it audio. Each change to the chat or the space's levels holds the caller's audio until
 * `refusal` answers again. A refusal, or a lost way to hear changes, drops what was held and ends
 * the call through `refused`.
 */
export function liveVoiceLevelGuard(input: {
  realtime: Pick<RealtimeFanout, "subscribe">;
  spaceId: string;
  threadId: string;
  /** Why the call may no longer go on, or undefined while it may. */
  refusal: () => Promise<string | undefined>;
  refused: (reason: string) => void;
  signal: AbortSignal;
}): LevelGuard {
  if (!isSecondfirePilot()) return (forward) => forward;
  const held: Array<() => void> = [];
  let checking = false;
  let again = false;
  let denied = false;

  function deny(reason: string) {
    if (denied) return;
    denied = true;
    held.length = 0;
    input.refused(reason);
  }

  async function recheck() {
    if (denied || input.signal.aborted) return;
    if (checking) {
      again = true;
      return;
    }
    checking = true;
    try {
      do {
        again = false;
        const reason = await input.refusal().catch(() => "Chat unavailable.");
        if (reason !== undefined) return deny(reason);
      } while (again && !input.signal.aborted);
    } finally {
      checking = false;
    }
    for (const send of held.splice(0)) send();
  }

  const subscriptions = [
    input.realtime.subscribe(threadTopic(input.threadId), () => void recheck()),
    // Document levels change through the space, not the chat.
    input.realtime.subscribe(spaceChangesTopic(input.spaceId), () => void recheck()),
  ].map((subscription) =>
    subscription.catch(() => {
      deny("Chat unavailable.");
      return async () => undefined;
    }),
  );
  const stop = () => {
    for (const subscription of subscriptions)
      void bestEffort(
        "live-voice.level-unsubscribe",
        subscription.then((unsubscribe) => unsubscribe()),
      );
  };
  if (input.signal.aborted) stop();
  else input.signal.addEventListener("abort", stop, { once: true });

  return (forward) => (payload) => {
    if (denied || input.signal.aborted) return;
    if (!checking) return forward(payload);
    if (held.length < MAX_HELD) held.push(() => forward(payload));
  };
}
