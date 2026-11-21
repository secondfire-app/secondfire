// Koala fork, Johnny (21/11/2026): il flusso dei casi del ponte non resta mezzo aperto.
// Dopo un riavvio della sola API il collegamento restava aperto senza più dati, e il ponte se ne
// accorgeva dopo quasi due minuti. Il server manda un battito ogni 20 secondi (HEARTBEAT_MS): se
// per 45 secondi non arriva nulla, come per l'app (IDLE_TIMEOUT_MS), il ponte lascia il flusso e
// si ricollega. Nessuna dipendenza.

/** Due battiti del server più un margine. */
export const IDLE_MS = 45_000;

/**
 * I pezzi di un flusso, uno alla volta. Se il server tace più di `idleMs` lancia un errore, così
 * chi legge si ricollega. Alla fine, in ogni caso, chiama `cancel` (chiude il collegamento).
 */
export async function* chunksOrIdle(body, idleMs = IDLE_MS, cancel = () => undefined) {
  const iterator = body[Symbol.asyncIterator]();
  try {
    for (;;) {
      let timer;
      const idle = new Promise((_resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(new Error(`nessun segnale dal server da ${Math.round(idleMs / 1000)} secondi`)),
          idleMs,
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
