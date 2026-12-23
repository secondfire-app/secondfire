// Secondfire, Johnny (21/11/2026): the bridge case stream does not stay half open.
// After an API-only restart the connection stayed open with no more data, and the bridge noticed
// only after almost two minutes. The server sends a heartbeat every 20 seconds (HEARTBEAT_MS): if
// nothing arrives for 45 seconds, as for the app (IDLE_TIMEOUT_MS), the bridge drops the stream
// and reconnects. No dependencies.

/** Two server heartbeats plus a margin. */
export const IDLE_MS = 45_000;

/**
 * Change of 22/11/2026: the bridge case stream beats every 5 seconds and says so on every
 * beat (`everyMs`). After three missed beats the bridge drops the stream: 15 seconds instead of 45,
 * so it reconnects sooner after an API restart. A server that does not say its interval
 * (an older version) stays at 45: three 5-second beats would drop that connection continuously.
 */
export function idleAfter(everyMs, fallback = IDLE_MS) {
  const every = Number(everyMs);
  if (!Number.isFinite(every) || every < 1_000 || every > 60_000) return fallback;
  return Math.max(every * 3, 6_000);
}

/**
 * Stream chunks, one at a time. If the server is quiet for longer than `idleMs` it throws, so
 * the reader reconnects. At the end, in every case, it calls `cancel` (closes the connection).
 */
export async function* chunksOrIdle(body, idleMs = IDLE_MS, cancel = () => undefined) {
  const iterator = body[Symbol.asyncIterator]();
  // A number, or a function read on every chunk: the wait can change while the stream is open.
  const wait = () => {
    const value = typeof idleMs === "function" ? idleMs() : idleMs;
    return Number.isFinite(value) && value > 0 ? value : IDLE_MS;
  };
  try {
    for (;;) {
      let timer;
      const ms = wait();
      const idle = new Promise((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`No signal from the server for ${Math.round(ms / 1000)} seconds`)),
          ms,
        );
      });
      let next;
      try {
        next = await Promise.race([iterator.next(), idle]);
      } finally {
        clearTimeout(timer);
      }
      if (next.done) return;
      yield next.value;
    }
  } finally {
    cancel();
  }
}
