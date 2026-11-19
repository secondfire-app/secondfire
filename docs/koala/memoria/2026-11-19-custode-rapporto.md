# Mappa della memoria e custode della memoria — 19/11/2026

Ramo `matteoeusebi/koala-custode-memoria-20261119`, creato dal fork a `9679f8fe3` (la versione installata nella copia owner il 19/11). Tutte le prove usano fogli inventati. Nessun dato vero è stato letto: né `~/.koala-manager/` né la copia owner.

## Blocco A. La mappa ignorava i collegamenti `[[cartella/foglio]]`

**Causa.** Il server riempie `MemorySheet.links` in `apps/api/src/memory-files.ts`, con il lettore `parseMemorySheet` di `packages/core/src/memory-sheet.ts`. Il lettore prendeva solo i collegamenti Markdown, cioè `[testo](cartella/foglio.md)` e `[testo][rif]`. Gli agenti scrivono `[[koalamanager/progetto-koala-manager]]`: per il lettore era testo semplice. Per questo nella mappa restavano solo i collegamenti del README.

**Correzione.** Lo stesso lettore ora prende anche i collegamenti fra doppie parentesi quadre:

| Forma                             | Esempio                                   |
| --------------------------------- | ----------------------------------------- |
| `[[percorso]]`                    | `[[koalamanager/progetto-koala-manager]]` |
| `[[percorso.md]]`                 | `[[legale/limiti-e-cautele.md]]`          |
| `[[percorso\|etichetta]]`         | `[[legale/fonti\|le fonti]]`              |
| `[[percorso#sezione]]`            | `[[amministrazione/fatture#oggi]]`        |
| `[[percorso#sezione\|etichetta]]` | `[[README.md#indice\|indice]]`            |

- `.md` è facoltativo.
- Il percorso si cerca prima dalla radice della memoria, poi dalla cartella del foglio. Esempio: `[[lezioni]]` scritto in `koalamanager/diario.md` trova `lezioni.md` se esiste, altrimenti `koalamanager/lezioni.md`. Gli agenti scrivono il percorso intero dalla radice, quindi in pratica vince la radice.
- Un collegamento a un foglio che non esiste resta fuori dalla mappa, come prima. Il lettore lo riporta a parte come «rotto» (`resolveMemoryReferences(...).broken`); oggi l'interfaccia non mostra un conteggio dei rotti, e la mappa non cambia. Il custode del blocco B usa questo elenco.
- Restano esclusi, come per i collegamenti Markdown:
  - il codice, sia in linea sia a blocchi;
  - gli indirizzi esterni (`[[https://…]]`);
  - le uscite dalla radice (`[[../../x]]`);
  - i rimandi al foglio stesso, anche `[[#sezione]]`;
  - gli allegati (`[[foto.png]]`, `![[contratto.pdf]]`).
- I collegamenti Markdown si leggono come prima: dalla cartella del foglio.

**Chi usa il lettore.** Un solo lettore per tutti:

- la mappa (`layoutMemoryGraph` in `memory-graph.ts`) disegna gli archi da `sheet.links`;
- il pannello «Fogli collegati» (`memoryNeighbors`) usa gli stessi `sheet.links`, nei due versi;
- la ricerca dei fogli (`memorySheets.list` con `query`) passa dalla stessa lettura del server, quindi i fogli trovati hanno gli stessi collegamenti.

Il testo del foglio aperto mostra ancora `[[…]]` come testo, senza renderlo cliccabile: è un'altra funzione e non fa parte di questo blocco.

**Istruzioni agli agenti.** Koala non indica agli agenti nessuna forma dei collegamenti. Nel codice non c'è un testo per gli agenti che parli di collegamenti fra fogli. Le descrizioni degli strumenti della memoria dello spazio arrivano dal server della memoria configurato con `KOALA_SPACE_MEMORY_MCP_URL`, che è fuori da questo repository; da lì viene la forma `[[…]]` che gli agenti usano. Il lettore ora accetta questa forma e quella Markdown, quindi non c'è niente da allineare.

**Prove.**

- `packages/core/src/memory-sheet.test.ts`, due casi nuovi. Il primo usa fogli inventati con tutte le forme, rotti, codice, allegati, indirizzi esterni e rimandi a sé. Il secondo controlla che vinca la radice quando il percorso esiste in tutti e due i posti, e che si passi alla cartella quando alla radice manca.
- `apps/api/src/memory-files.test.ts`, un caso nuovo su una cartella vera di fogli inventati: lettura, elenco per la mappa e il pannello, e ricerca danno gli stessi collegamenti. Il README con un collegamento Markdown resta com'era.
- Le prove già presenti della memoria (core, server, pagina web) restano verdi.

| File                                     | Che cosa cambia                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------- |
| `packages/core/src/memory-sheet.ts`      | Lettura di `[[…]]`, candidati radice/cartella, `resolveMemoryReferences` con i rotti. |
| `apps/api/src/memory-files.ts`           | Il server risolve i collegamenti con i fogli esistenti attraverso lo stesso lettore.  |
| `packages/core/src/memory-sheet.test.ts` | Prove di regressione.                                                                 |
| `apps/api/src/memory-files.test.ts`      | Prova sul server con fogli inventati.                                                 |
