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
 * Follows the chat a side chat was opened from, which the phone does not show next to it, and
 * calls `changed` as soon as that chat gets new contents, and after every reconnect, which may
 * have missed some.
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
  signal: AbortSignal,
) {
  let retryMs = 500;
  while (!signal.aborted) {
    await bestEffort(
      "follow side chat parent",
      (async () => {
        const { cursor } = await parent.head(signal);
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
    if (signal.aborted) return;
    changed();
    await abortableDelay(retryMs, signal);
    retryMs = Math.min(retryMs * 2, 30_000);
  }
}
