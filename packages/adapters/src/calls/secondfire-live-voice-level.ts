import type { RealtimeFanout } from "@secondfire/adapter-kit";
import { isSecondfirePilot } from "@secondfire/core";
import { spaceChangesTopic, threadTopic } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";

/** Audio held while one recheck runs; a check takes milliseconds, so this is never reached. */
const MAX_HELD = 500;

type LevelGuard = (forward: (payload: string) => void) => (payload: string) => void;

/**
 * A call reaches an outside voice provider, so a chat that becomes Reserved mid-call must stop
 * sending it audio. Each change to the chat or the space's levels holds the caller's audio until
 * `refusal` answers again. While the server cannot hear those changes, the caller's audio is
 * dropped, held audio included, and it flows again only after a fresh check once the signal is
 * back. A refusal, or a subscription that fails, drops what was held and ends the call through
 * `refused`.
 */
export function liveVoiceLevelGuard(
  chat: {
    realtime: Pick<RealtimeFanout, "subscribe" | "watchConnection">;
    spaceId: string;
    threadId: string;
  },
  call: {
    /** Why the call may no longer go on, or undefined while it may. */
    refusal: () => Promise<string | undefined>;
    refused: (reason: string) => void;
    signal: AbortSignal;
  },
): LevelGuard {
  const input = { ...chat, ...call };
  if (!isSecondfirePilot()) return (forward) => forward;
  const held: Array<() => void> = [];
  let checking = false;
  let again = false;
  let denied = false;
  // A fanout without a watcher delivers in this process, so its changes are never missed.
  let connected = !input.realtime.watchConnection;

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
    const release = held.splice(0);
    // Only a check that ends with the signal still heard may release what it held.
    if (denied || input.signal.aborted || !connected) return;
    for (const send of release) send();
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
  const unwatch = input.realtime.watchConnection?.((now) => {
    if (now === connected) return;
    connected = now;
    // Audio held for a check is dropped with the signal, not sent once that check ends.
    if (!now) held.length = 0;
    // A change may have gone unheard while the signal was lost.
    else void recheck();
  });
  const stop = () => {
    unwatch?.();
    for (const subscription of subscriptions)
      void bestEffort(
        "live-voice.level-unsubscribe",
        subscription.then((unsubscribe) => unsubscribe()),
      );
  };
  if (input.signal.aborted) stop();
  else input.signal.addEventListener("abort", stop, { once: true });

  return (forward) => (payload) => {
    if (denied || input.signal.aborted || !connected) return;
    if (!checking) return forward(payload);
    if (held.length < MAX_HELD) held.push(() => forward(payload));
  };
}
