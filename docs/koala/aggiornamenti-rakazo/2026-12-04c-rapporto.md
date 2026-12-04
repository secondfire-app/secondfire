# Giro 13 — verifiche e trasferimento degli spazi

**FERMO: 145 prove Vitest rosse, 8 nel confronto largo PostgreSQL e 28 controlli strutturali rossi.**

Il candidato `dc1bbd099` riprende il giro 13 da `e79871b4b`. La testa ufficiale resta `a4cc9965c9c5fb3f504fefa39d0221a1c12abf41`, unita in `71903f588`. Il [rapporto dell’unione](2026-12-04b-rapporto.md) conserva le 23 proposte e le risoluzioni dei conflitti.

## Correzioni

- **Login modello.** Le sessioni scadute si chiudono anche fra processi. Lo scollegamento termina gli accessi pendenti. Gli errori del fornitore conservano la classificazione e mostrano un testo fisso, così la risposta grezza resta fuori dalla risposta al client. La lista per fornitore del 4 dicembre si applica al salvataggio, alle verifiche del catalogo, alla ripresa e alla conclusione di OAuth.
- **Voce.** Il pannello segue le concessioni dei singoli modelli aziendali. Gli aggiornamenti in ritardo cedono al dato più recente. Il successo dopo il salvataggio ha una conferma e l’eventuale errore successivo di lettura ha un avviso distinto.
- **Webhook e browser.** Il banco webhook fornisce il tipo di consegna previsto. I controlli delle routine d’evento restano attivi. Il banco del browser usa l’accesso reale del titolare come condizione di partenza. Ogni strumento Koala aggiunto alla lista dei bot d’accesso ha una classificazione esplicita.
- **Trasferimento.** Ogni tabella Koala ha una regola. Gli spazi di aziende con configurazione condivisa si trasferiscono insieme. Le concessioni e le revoche viaggiano con la conoscenza. I dischi in quarantena restano sulla sorgente. Un’importazione di prova conserva la chat privata leggibile dal proprietario, con risposte vuote per il titolare dell’azienda e per un ospite senza concessione. [Piano di trasferimento](2026-12-04c-trasferimento-spazi.md)
- **Altre regressioni.** Tornano l’elenco dei colleghi per gli agenti, la riproduzione video direttamente in chat, la verifica sullo spazio sospeso e la ricerca del titolo che scarta il carattere NUL prima di interrogare PostgreSQL. Il limite della memoria resta di 16 KB. Durante l’annullamento degli inviti rimangono in attesa anche i collegamenti del collaboratore. Il riferimento facoltativo di Tailscale usa il registro a nome esplicito, con lo stesso tag e la stessa impronta.

## Riscontri mirati

- 483 prove verdi nei dieci file del login, della voce, degli aggiornamenti dell’agente, del browser e delle tabelle di trasferimento.
- PostgreSQL 31 su 31 su `fe2801cb7`. Passano le 23 prove di esportazione e importazione e le otto di OAuth fra processi.
- La prima ripetizione dei 117 file con esiti rossi ha registrato 400 passaggi per nome, 15 prove in file verdi con titoli cambiati e 197 dei 612 esiti originali ancora rossi. I rossi della prima ripetizione hanno guidato le correzioni successive. Due lanci diagnostici sovrapposti sono stati arrestati e sostituiti da un lancio singolo su un registro nuovo. La ripetizione valida è in `ripetizione-117-singola`.
- La prova completa avviata su `3ac2bd313` è stata interrotta per correggere un ciclo d’importazione che fermava sei file prima del primo test. La ripetizione mirata del caricamento ha poi fatto passare 332 prove su 332 in otto file, compresi quelli del programma Claude Code e di OAuth.
- L’attesa Mac trovata fra i 612 rossi iniziali è `packages/testkit/src/infra/compose-installer-smoke.test.ts`, prova `passes every infra/compose/*.smoke.sh`. L’incarico elenca anche `packages/testkit/src/infra/backup-scripts.test.ts` e la prova `apt-security` dell’aggiornatore. Nella serie iniziale nessuna delle due è rossa.

## Verifica completa del candidato

| Controllo                       | Esito su `dc1bbd099`                                                          |
| ------------------------------- | ----------------------------------------------------------------------------- |
| Tipi                            | 25 controlli verdi su 25.                                                     |
| Lint                            | Verde.                                                                        |
| Vitest, normale                 | 37.744 verdi, 145 rossi e 3.753 ignorati da Vitest. Tutti i file si caricano. |
| Vitest, mescolata               | Stesse prove passate e stessi 145 rossi. Seme `20261204`.                     |
| Aggiornatore                    | 274 prove verdi.                                                              |
| Sei controlli dell’installatore | Tutti verdi.                                                                  |

Il confronto dei 612 esiti originali trova 447 prove verdi con lo stesso nome, 27 prove in file verdi con titoli cambiati e 138 ancora rosse. L’unico rosso nelle attese Mac è il controllo Compose sopra indicato. Le due prove note come instabili sotto carico sono verdi. Il confronto per prova è in `classificazione-612-finale.tsv` nella cartella dei registri.

La scorciatoia per gli screenshot e l’archivio dei ticket restano fuori dalle approvazioni del giro. I provider di memoria esterni restano fuori dalle impostazioni. Il catalogo applica le scelte sui fornitori del 4 dicembre. Le prove dell’originale che si aspettano comportamenti diversi sono ancora presenti. Il registro conserva anche gli altri rossi, compresi due casi del banco della dettatura con modello aziendale e le attese sul nome del comando desktop in italiano.

Due prove web, l’ingresso e il riepilogo personale, si fermano quando il mock del client RPC non espone `selectedSpaceId`. Il registro degli errori distingue questi riscontri dagli esiti funzionali ancora da isolare. L’elenco nominale completo è in `diagnosi-145-rossi.tsv`.

La variante dello script usata per riutilizzare le dipendenze ha ereditato `DOCKER_CONFIG=$HOME/.koala-manager/docker-config` dall’incarico. Nei registri delle due serie Vitest i casi che avviano i contenitori Docker di backup e del computer sono saltati dalla configurazione ordinaria delle prove. I sei controlli dell’installatore simulano Docker. La serie su PostgreSQL vero usa il proprio `config.json` vuoto e il proprio contenitore.

## PostgreSQL 18

Le due migrazioni passano. Il confronto largo ha eseguito 359 file in 30 gruppi con il ruolo applicativo senza privilegi di bypass. Risultato: 3.400 verdi, 8 rossi e 3 ignorati dal banco.

Passano il trasferimento degli spazi (23), il login OAuth fra processi (8), la sicurezza per riga (25), il commercialista (48) e le tre migrazioni dalle copie storiche. Sono verdi anche l’importazione di agenti (18), le approvazioni MCP (6), la separazione fra spazi (4) e le chat personali (73).

Fra gli 8 rossi del confronto largo, tre si aspettano la scorciatoia per catturare e allegare screenshot, fuori dalle approvazioni. Due prove sulle valutazioni degli strumenti non consumano tutti i passaggi del modello simulato. Il conteggio dell’uso di un agente rimosso restituisce un’esecuzione, due chiamate e 14 token dove la prova attende zero esecuzioni, una chiamata e quattro token. La verifica della durata di una concessione supera il massimo di 180 giorni di quattro millisecondi. La query per gli allegati impiega 31,267 ms contro un limite di 30 ms.

Nella serie del database con ruolo amministrativo passano 372 prove, ne fallisce una e una è ignorata dal banco. Il rosso ripete il controllo della query degli allegati, questa volta a 38,112 ms.

La serie applicativa dedicata ha passato 1.156 prove, con due ignorate dal banco. Nella ripetizione isolata delle due soglie passano tutte e cinque le prove dei due file. Il terzo passaggio della query degli allegati impiega 29,143 ms. I rossi delle serie complete restano nei registri.

## Controlli strutturali

Sono verdi 208 controlli su 236. I 28 rossi hanno gli stessi nomi della verifica precedente su `142219e7c`. Comprendono 24 controlli già rossi nel giro 12 e quattro nuove regole che rilevano righe precedenti all’unione. Il confronto con il primo tentativo del giro 13 e i nomi delle prove sono in `strutturali-confronto.txt` nella cartella dei registri. La cartella delle prove del giro precedente conserva `confronto-strutturali.md`.

## Comandi ed esiti

- `zsh verifica-dipendenze-presenti.sh <ramo> <prove> 20261204` registra `check 0`, `lint 0`, `vitest 1`, `vitest-mescolato 1`, `updater 0` e sei controlli `smoke` con codice `0`. Vedasi `esiti.txt` in `verifica-completa-dc1bbd099`.
- `zsh verifica-db.sh <ramo> <prove-db>` registra `db-migrate 0`, `migrate-again 0`, `postgres-tutte 1`, `postgres-db 1` e `postgres-app 0`. Vedasi `esiti.txt` in `verifica-postgres-dc1bbd099`.
- `node --test --test-concurrency=1 scripts/checks/*.test.mjs` esce con codice `1`. Vedasi `strutturali.log`.
- `zsh verifica-db-ripetizione.sh <ramo> <prove-db> <due-file>` registra due migrazioni e `postgres-tutte` con codice `0`. Vedasi `ripetizione-postgres-soglie`.

Le serie complete si sono concluse una alla volta sullo stesso commit. Il contenitore temporaneo è stato rimosso dopo ciascuna serie PostgreSQL. Restano da correggere o verificare gli esiti funzionali ancora aperti. Il confronto dei permessi usa dati inventati. La rilettura indipendente resta a Koala Team.
