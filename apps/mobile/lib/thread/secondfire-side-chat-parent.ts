import { abortableDelay } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging/best-effort";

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
 * connection takes the parent's cursor, then listens from it. Once the server has opened the
 * stream, it calls `changed` so the level is read again for that connection, and `live(true)`;
 * every new content in the parent calls `changed` again. When the stream closes it calls
 * `live(false)`, so the chat stays guarded until the next connection opens. Calls from a
 * connection that has already ended, or after `signal` aborts, are dropped.
 */
export async function followSideChatParent(
  parent: {
    head: (signal: AbortSignal) => Promise<{ cursor: number }>;
    subscribe: (
      cursor: number,
      onEvent: (event: { type: string }) => void,
      onOpen: () => void,
      signal: AbortSignal,
    ) => Promise<unknown>;
  },
  changed: () => void,
  live: (following: boolean) => void,
  signal: AbortSignal,
) {
  let retryMs = 500;
  while (!signal.aborted) {
    const connection = new AbortController();
    const stop = () => connection.abort();
    signal.addEventListener("abort", stop, { once: true });
    await bestEffort(
      "follow side chat parent",
      (async () => {
        const { cursor } = await parent.head(connection.signal);
        await parent.subscribe(
          cursor,
          (event) => {
            if (connection.signal.aborted) return;
            if (CONTENT_EVENTS.has(event.type)) changed();
            retryMs = 500;
          },
          () => {
            if (connection.signal.aborted) return;
            changed();
            live(true);
          },
          connection.signal,
        );
      })(),
    );
    connection.abort();
    signal.removeEventListener("abort", stop);
    if (signal.aborted) return;
    live(false);
    await abortableDelay(retryMs, signal);
    retryMs = Math.min(retryMs * 2, 30_000);
  }
}
