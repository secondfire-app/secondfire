# Guida di Koala

Questa cartella è l'unica fonte della Guida di Koala. Ogni file `NN-<id>.md` è un capitolo, in italiano semplice.

La stessa fonte si legge in due modi:

- **persone:** la pagina «Guida» dell'app (menu dell'account, voce «Guida»), con capitoli, ricerca e link diretti come `/app/guide/chat`;
- **agenti:** la competenza integrata «Koala», che ogni agente legge con `skill_read`.

## Come si aggiorna

1. Chi cambia una funzione aggiorna il capitolo che la spiega, nello stesso ramo.
2. Poi esegue `corepack pnpm koala:guida`: rigenera `packages/contracts/src/koala-guide.generated.ts`, il modulo che leggono l'app e la competenza.
3. La prova `packages/contracts/src/koala-guide.test.ts` è rossa se il modulo non corrisponde ai capitoli, se manca un campo, se compare un nome di modello o la parola «bot».

## Formato di un capitolo

```markdown
---
id: chat
titolo: Chat
pubblico: persone        # persone | agenti
riassunto: Una riga che dice di che cosa parla il capitolo.
stato: pronto            # pronto | in-arrivo
aggiornato: 2026-11-21
---

Testo del capitolo, con titoli `##` per le parti.
```

- `id`: lettere minuscole, cifre e trattini; è anche il link (`/app/guide/<id>`).
- Le parti ancora in costruzione si segnano nel testo con «**In arrivo.**» all'inizio del paragrafo; un capitolo intero in costruzione ha `stato: in-arrivo`.
- Esempi veri dell'app, fra virgolette basse: «Crea un team Sito web con…».
- Niente nomi di modelli, niente «bot»: si dice «agente».

Questo file non è un capitolo: il generatore legge solo i file che cominciano con due cifre.
