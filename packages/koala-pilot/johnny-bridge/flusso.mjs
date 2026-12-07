// Koala fork, Johnny (21/11/2026): il flusso dei casi del ponte non resta mezzo aperto.
// Dopo un riavvio della sola API il collegamento restava aperto senza più dati, e il ponte se ne
// accorgeva dopo quasi due minuti. Il server manda un battito ogni 20 secondi (HEARTBEAT_MS): se
// per 45 secondi non arriva nulla, come per l'app (IDLE_TIMEOUT_MS), il ponte lascia il flusso e
// si ricollega. Nessuna dipendenza.

/** Due battiti del server più un margine. */
export const IDLE_MS = 45_000;

/**
 * Ritocco del 22/11/2026: il flusso dei casi del ponte batte ogni 5 secondi e lo dice in ogni
 * battito (`everyMs`). Con tre battiti mancati il ponte lascia il flusso: 15 secondi invece di 45,
 * così dopo un riavvio dell'API si ricollega prima. Un server che non dice ogni quanto batte
 * (una versione di prima) resta a 45: con lui tre battiti da 5 lo farebbero cadere di continuo.
 */
export function idleAfter(everyMs, fallback = IDLE_MS) {
  const every = Number(everyMs);
  if (!Number.isFinite(every) || every < 1_000 || every > 60_000) return fallback;
  return Math.max(every * 3, 6_000);
}

/**
 * I pezzi di un flusso, uno alla volta. Se il server tace più di `idleMs` lancia un errore, così
 * chi legge si ricollega. Alla fine, in ogni caso, chiama `cancel` (chiude il collegamento).
 */
export async function* chunksOrIdle(body, idleMs = IDLE_MS, cancel = () => undefined) {
  const iterator = body[Symbol.asyncIterator]();
  // Un numero, oppure una funzione letta a ogni pezzo: l'attesa può cambiare a flusso aperto.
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
          () => reject(new Error(`nessun segnale dal server da ${Math.round(ms / 1000)} secondi`)),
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
