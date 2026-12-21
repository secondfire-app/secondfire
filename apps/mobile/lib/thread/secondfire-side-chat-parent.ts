import { abortableDelay } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging/best-effort";

// Events that can bring a document, a quote or a run's data into a chat.
const CONTENT_EVENTS = new Set([
  "thread.message.created",
  "thread.message.updated",
  "thread.artifact",
  "thread.cleared",
  "run.completed",
]);

/**
 * Follows the chat a side chat was opened from, which the phone does not show next to it. Each
 * connection takes the parent's cursor first, then calls `changed` so the level is read again,
 * then listens from that cursor, so no change falls between the read and the stream. `live` says
 * whether a stream is following; while it is not, a change could go unseen, so the chat stays
 * guarded.
 */
export async function followSideChatParent(
  parent: {
    head: (signal: AbortSignal) => Promise<{ cursor: number }>;
    subscribe: (
      cursor: number,
      onEvent: (event: { type: string }) => void,
      signal: AbortSignal,
    ) => Promise<unknown>;
  },
  changed: () => void,
  live: (following: boolean) => void,
  signal: AbortSignal,
) {
  let retryMs = 500;
  while (!signal.aborted) {
    await bestEffort(
      "follow side chat parent",
      (async () => {
        const { cursor } = await parent.head(signal);
        changed();
        live(true);
        await parent.subscribe(
          cursor,
          (event) => {
            if (CONTENT_EVENTS.has(event.type)) changed();
            retryMs = 500;
          },
          signal,
        );
      })(),
    );
    live(false);
    if (signal.aborted) return;
    await abortableDelay(retryMs, signal);
    retryMs = Math.min(retryMs * 2, 30_000);
  }
}
