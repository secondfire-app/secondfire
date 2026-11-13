# Passo 0.4b — Risposte degli agenti

Data: 13 novembre 2026. Ramo: `matteoeusebi/koala-manager-fase0-fondamenta`. Base: `90b1b75`.

Commit di implementazione: `69885a55ae5321427ec0e63cd787bb3cea5b95aa`.

## Costruzione

Quattro migrazioni nuove, senza modificare le migrazioni dei passi chiusi. Il pacchetto `models` espone un contratto per il testo a flusso, un collegamento OpenAI compatibile e un sostituto deterministico. Il nuovo pacchetto server `responses` coordina identità, prenotazione dei consumi, versione pubblicata, ricerche, pubblico, cronologia, chiamata e salvataggio. Le schermate mostrano risposta, fonti, stato, arresto e ripetizione esplicita; Azienda mostra consumi e tetto al solo titolare.

### Residui 0.4a

- Cambi di persone e agenti: limite atomico per persona, anche fra aziende, 30 operazioni al minuto, prima degli eventi. Configurazione `koala.room_change_limit`, errore italiano. La tabella privata non è accessibile alle API.
- Allegati: controllo del limite dei messaggi prima di caricare. Se un invio concorrente esaurisce il limite dopo il controllo, annullamento del nuovo documento senza messaggio e rimozione del relativo oggetto Storage. La funzione privilegiata verifica autore, prima versione e assenza di citazioni.
- Posti PDF: presa, recupero e rilascio passano dallo stesso lucchetto atomico per posto. Prova con otto processi reali su due posti abbandonati; nessun processo vivo perde il posto per un recupero concorrente.
- Pulizia delle assegnazioni pregresse di documenti di conversazione, comprese quelle di versioni pubblicate. La sospensione del solo controllo di immutabilità è circoscritta alla migrazione, poi riattivata. La prova riproduce il vecchio dato e verifica la copia della nuova bozza dopo la pulizia.
- Prove aggiunte: browser che tenta un invio pubblico sul nome privato di un collega; cursore nascosto equivalente a inesistente; risposta privata rifiutata dopo l'uscita del destinatario.

Le prime prove hanno dimostrato il limite mancante e il controllo preliminare assente; la prova PDF ha fallito prima del lucchetto. La prova del destinatario uscito passava già. La prima preparazione della prova del destinatario uscito aveva un'aspettativa errata sul valore di ritorno vuoto: è stato corretto. Non viene presentato come difetto del prodotto.

### Contratto del testo

Configurazione esclusivamente server: `MODEL_BASE_URL` terminante in `/v1`, `MODEL_API_KEY`, `MODEL_STANDARD`, `MODEL_ADVANCED`. Il livello pubblicato sceglie il nome richiesto; i metadati del flusso forniscono il nome effettivo. Richiesta diretta a `/v1/chat/completions`, senza SDK che ritenti, senza strumenti o navigazione. Sono vietati anche i reindirizzamenti HTTP.

Il lettore SSE gestisce frammenti, terminatori CRLF, metadati e conteggi, richiede la chiusura completa del flusso e distingue errore, tempo scaduto, interruzione e annullamento. Limiti: 60 secondi, 2.048 token in uscita, 18.000 caratteri ricevuti. Il sostituto risponde dal contenuto ricevuto, espone la richiesta alla sola prova e simula tutti gli errori richiesti.

Nessun testo del fornitore viene copiato negli errori. I registri riportano codice di errore e identificativo di esecuzione; non contengono richiesta, documenti o credenziali. Le prove usano una chiave sentinella inventata per verificare la mancata esposizione.

### Struttura della richiesta

1. Un messaggio `system`: istruzioni della versione pubblicata e regole fisse che dichiarano non eseguibili i dati successivi e richiedono citazioni.
2. Un messaggio `user`: JSON racchiuso fra delimitatori `<koala_data>`, con domanda, cronologia e passaggi. I caratteri angolari nei dati sono codificati, quindi un documento non può chiudere il delimitatore.
3. Ogni passaggio contiene contenuto, titolo, versione e pagina/sezione. Non contiene identificativi interni. La cronologia contiene autore e testo, senza identificativi.

Massimo 20 messaggi precedenti, 1.000 caratteri ciascuno, 10 passaggi e 64.000 byte UTF-8 per l'intera richiesta serializzata. I primi 500 caratteri della domanda alimentano la ricerca; la domanda completa entra nel testo. Una richiesta troppo grande viene rifiutata prima del modello, senza troncare istruzioni o domanda. I passaggi sospetti sono esclusi e registrati per riferimento; una riga fissa nella risposta ne segnala l'esclusione. Il rapporto non riproduce richieste complete.

### Pubblico e accessi

La ricerca usa la stessa combinazione lessicale/vettoriale del passo 0.3, con due interrogazioni e permessi applicati prima del punteggio. L'insieme comprende documenti della versione e allegati della conversazione. Entrambe le ricerche vengono eseguite con la sessione della persona e RLS, mai con la chiave di servizio. La ricerca condivisa verifica tutti i membri attuali; quella personale soltanto chi chiede.

Se la ricerca personale restituisce passaggi assenti da quella comune, il server scrive il messaggio pubblico fisso richiesto e costruisce la risposta privata con il pubblico personale. Il messaggio fisso non passa dal modello e non ha fonti nascoste. La cronologia viene filtrata per tutti i destinatari effettivi. Una domanda già privata o nascosta a parte della stanza non viene resa pubblica.

I diritti vengono ricontrollati durante il flusso e al completamento. Revoca, uscita, ritiro, cambio di versione o eliminazione della domanda interrompono il lavoro. Le fonti dei messaggi di cronologia e della domanda vengono propagate alla risposta, oltre ai passaggi realmente inviati: una citazione indiretta non perde i suoi permessi. Le notifiche usano il sistema privato del passo 0.4a, con solo `changed: true` e lettura successiva mediante RLS.

Le tre nuove tabelle pubbliche hanno RLS e privilegi espliciti. `agent_executions` richiede gestione degli agenti e accesso a domanda, risposta, fonti usate/escluse e cronologia; una risposta privata resta del richiedente. Il richiedente ordinario dispone soltanto di una funzione che restituisce l'esito minimo dei propri invii. Client anonimi e autenticati non scrivono esecuzioni, consumi o messaggi con autore agente.

### Concorrenza, salvataggio e consumi

Un vincolo unico parziale e blocchi sulle righe impediscono due esecuzioni attive o completate per domanda e agente. Un errore può essere riprovato solo esplicitamente. La risposta completa, le fonti, il legame con la domanda e il consuntivo sono salvati nella stessa transazione. Nessuna risposta parziale viene salvata come completa. Il messaggio pubblico fisso viene riutilizzato nelle ripetizioni.

La prenotazione precede anche la ricerca della versione. Il tetto iniziale è `MODEL_MONTHLY_TOKEN_LIMIT`, predefinito 1.000.000 token. Ogni chiamata riserva 70.000 token, stima prudente rispetto ai limiti della richiesta e della risposta. Blocchi per azienda/mese serializzano chiamate concorrenti. Il mese è UTC. Il titolare vede avviso all'80%, consumi registrati, consumi prenotati e modifica del tetto. Nessun altro ruolo può modificarlo.

Se il fornitore comunica entrambi i conteggi, vengono registrati quelli. Se mancano dopo l'avvio, anche in errore o annullamento, resta addebitata la stima; prima dell'avvio non si addebita consumo. Una prenotazione che non entra nello spazio residuo blocca la chiamata anche prima del 100%: il messaggio lo spiega. Un processo arrestato resta prenotato fino alla verifica successiva, dopo tre minuti; viene chiuso come fallito e un completamento tardivo non può scrivere.

L'esecuzione conserva domanda, risposta, agente/versione, livello, modello effettivo disponibile, riferimenti dei passaggi usati/esclusi e della cronologia, token comunicati, durata, visibilità, esito e motivo. Rifiuti per tetto e versione producono una riga di sistema privata e una registrazione senza chiamare il modello.

## Verifica

Log locali ignorati da git: `.local/phase04b/`. Tutte le prove ordinarie usano dati inventati e sostituti deterministici. I conteggi sono letti dall'uscita dei comandi, non stimati. CLI Supabase locale 3.1.0 con `DOCKER_CONFIG="$PWD/.local/docker"` e `DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"`.

| Comando | Codice | Risultato verificato |
| --- | --- | --- |
| `pnpm db:reset` | 0 | 26 migrazioni applicate; `reset-verified.log`. |
| `pnpm db:types` | 0 | Tipi rigenerati; `types-final.log`. |
| `pnpm lint` | 0 | Nessun errore o avviso ESLint; `lint-delivery.log`. |
| `pnpm typecheck` | 0 | 6 pacchetti, tipi delle route Next, script e prove; `typecheck-delivery.log`. |
| `pnpm test` | 0 | 12 file, 130 prove, 3,12 secondi; `unit-delivery.log`. |
| `pnpm test:e2e` | 0 | 19 prove su Chrome locale, 2,6 minuti; `e2e-verified.log`. |
| `pnpm exec supabase db lint --schema public,private --level warning --fail-on error` | 0 | Nessun errore; un avviso preesistente, descritto sotto; `sql-lint-delivery.log`. |
| `pnpm test:db` | 0 | 24 file, 298 prove; 268,27 secondi; `db-second-full.log`. |
| `pnpm build` | 0 | 19 route più proxy, generazione 17/17, nessun avviso sul tracciamento; `build-delivery.log`. |
| `pnpm exec tsx scripts/with-local-env.ts tsx tests/production/pdf.ts` | 0 | 1 prova PDF con build reale: processo incluso, estrazione, indice e download; `production-delivery.log`. |
| `MODEL_API_KEY=<sentinella inventata> pnpm exec tsx scripts/with-local-env.ts tsx scripts/check-client-secrets.ts` | 0 | 22 asset pubblici controllati, nessuna chiave di servizio o modello; `client-secrets.log`. Stessa sentinella passata soltanto all'ambiente del comando di build. |
| `pnpm test:model` | 0 | 1 file e 1 prova saltati, nessuna chiamata; `model-skip.log`. |

Copertura unitaria complessiva: istruzioni 95,76% (520/543), rami 92,93% (263/283), funzioni 96,19% (101/105), righe 98,44% (379/385). Per pacchetto, nell'ordine istruzioni/rami/funzioni/righe: `core` 100/99,04/100/100%; `models` 97,87/100/91,3/100%; `documents` 91,56/81/95,45/96,51%. Tutti superano l'80%.

Il controllo SQL segnala `private.preview_conversation_member`: funzione `STABLE` che chiama `private.deny_conversation`, dichiarata implicitamente `VOLATILE`. Il ramo chiamato solleva un errore. La definizione viene dalla migrazione immutata `20261113142057_phase04_security_predicates.sql`; nessun nuovo errore nelle funzioni del passo. Restano anche gli avvisi CLI sulla futura rinomina delle opzioni signup.

Copertura del motore `packages/responses`, eseguito contro Supabase vero: istruzioni 92,94% (79/85), rami 81,94% (59/72), funzioni 100% (10/10), righe 100% (52/52). Soglia dell'80% impostata anche su questo pacchetto. Le regole SQL sono verificate funzionalmente, non presentate come copertura V8.

Le 298 prove comprendono le 267 precedenti, 25 casi delle risposte e 6 residui. Verificano tutte le vie richieste: letture dirette e annidate, conteggi, WebSocket, fonte revocata, identità diversa, cronologia nascosta, testi sospetti, due chiamate concorrenti, tutti gli errori, assenza di consumi comunicati, richiesta troppo grande, processo abbandonato e domanda cancellata. Le prove ispezionano la richiesta ricevuta dal sostituto, non soltanto la risposta.

### Esecuzioni intermedie

| Log / comando | Codice | Evidenza e correzione |
| --- | --- | --- |
| `residues-before.log`, prova database mirata | 1 | 3 fallite, 1 riuscita: due residui confermati e un'aspettativa errata sul ritorno vuoto della fixture. |
| `residues-before2.log`, stessa prova | 1 | 2 fallite, 2 riuscite dopo la correzione della fixture; limite dei cambi e controllo preliminare mancanti. |
| `pdf-before.log`, prova unitaria mirata | 1 | 1 fallita, 5 riuscite prima del lucchetto. |
| `residues-after.log`, prova mirata | 0 | 4 prove riuscite; poi aggiunti gli altri due casi nella suite completa. |
| `responses-first.log`, prova mirata | 1 | Preparazione rifiutata: il permesso agenti deve essere concesso con la sessione del titolare; 15 prove saltate. Fixture corretta. |
| `responses-second.log`, prova mirata | 0 | 15 prove riuscite; poi ampliate a 25. |
| `unit-first.log`, `unit-second.log`, `unit-final2.log`, `pnpm test` | 0 ciascuno | 129, 130 e 130 prove riuscite rispettivamente. |
| `lint-first.log`, `lint-second.log`, `pnpm lint` | 0 ciascuno | Nessun errore o avviso. |
| `types-first.log`, `typecheck-second.log`, `pnpm typecheck` | 0 ciascuno | Pacchetti e prove controllati. |
| `reset-residues.log`, `reset-executions.log`, `reset-context.log` | 0 ciascuno | Reset locali intermedi: 23, 26 e 26 migrazioni. |
| `e2e-existing-first.log`, due prove browser | 1 | 2 fallite: confronto dell'origine nella route e pannello secondario già aperto. Corretti confronto dell'host e sequenza della prova. |
| `e2e-responses-first.log`, sei prove browser | 1 | 4 riuscite, 2 fallite: selettore di fonte ambiguo e scadenza di navigazione. Selettore reso specifico; indagine sulle attese. |
| `db-first-full.log`, `pnpm test:db` | 1 | 295 prove riuscite, ma copertura dei rami 77,77%, sotto soglia. Aggiunti annullamento immediato, flusso senza chiusura e domanda cancellata. |
| `unit-final.log`, `pnpm test` | 1 | Nessuna prova eseguita: cartella della copertura già occupata dalla suite database. Ora le due configurazioni usano cartelle distinte. |
| `e2e-full.log`, `pnpm test:e2e` | 1 | 16 riuscite, 3 fallite per attese/navigazione durante sovrapposizione con build e database. Il giro senza sovrapposizione ha superato gli stessi tre percorsi. La causa della sovrapposizione resta un'inferenza, non una prova di un difetto del prodotto. |
| `e2e-final.log`, `pnpm test:e2e` | 1 | 18 riuscite, 1 fallita: attesa unica per creazione chat e risposta. |
| `e2e-personal-diagnostic.log`, tre ripetizioni con traccia | 1 | 2 riuscite, 1 fallita: nella traccia fallita la creazione richiede 8,6 secondi, nessuna richiesta al modello prima della scadenza. Attese separate. |
| `e2e-delivery.log`, `pnpm test:e2e` | 1 | 18 riuscite, 1 fallita: arresto prima della presa in carico, quindi nessuna esecuzione annullata. La prova ora attende testo a flusso e verifica l'esito registrato prima di riprovare. |
| `build-first.log`, `pnpm build` | 0 | Build riuscita con un avviso sul tracciamento dei percorsi PDF temporanei. Aggiunta l'esclusione puntuale indicata dal compilatore. |

I log browser comprendono anche errori di prova intenzionali e avvisi Next di connessioni chiuse durante navigazione/arresto, oltre a letture di utenti già eliminati dal teardown. Non sono stati soppressi con gestori globali; non contengono chiavi né testi dei documenti. Non viene dichiarato un log browser privo di avvisi.

## Prova reale separata

Non è stato chiamato alcun modello reale. `pnpm test:model`, senza abilitazione, deve mostrare una prova saltata. Per eseguirla in seguito, esportare in modo sicuro le quattro variabili `MODEL_*` del collegamento autorizzato, quindi:

```sh
RUN_MODEL_TEST=1 pnpm test:model
```

La prova verifica soltanto flusso, chiusura e modello effettivo. Non stampa chiave o risposta. Non richiede documenti né credenziali di produzione. Il costo e l'autorizzazione di quel servizio restano fuori da questo incarico.

## Schermate e limiti

Guardati i tre PNG richiesti e lette note e token. La stanza riprende colori, spazi e pannelli dei PNG approvati. Catture verificate in `.local/phase04b/room-public.png`, `room-private.png`, `room-other-person.png` e `personal.png`; restano locali e ignorate da git. Persone, agenti e allegati hanno comandi di aggiunta chiusi; rimozioni e uscita sono discrete. Citazione e visibilità sono in un comando secondario, gli eventi sono compatti e il pannello non replica «Nuova chat». Il file ha etichetta «File». Sono presenti vuoto, caricamento, errore, tastiera, nome e dicitura «dipendente virtuale», fonti con posizione, arresto e ripetizione. La risposta privata nella stanza riporta le due righe richieste; la chat personale mantiene soltanto il proprio avviso di riservatezza. I moduli aperti e i testi lunghi allungano la pagina rispetto ai disegni. Non svolti confronto pixel per pixel, audit completo con lettore di schermo o prove su altri browser.

Differenze rispetto ai PNG: contenuti inventati delle prove, orari dinamici, fonti cliccabili anziché sole etichette illustrative, riepilogo dei consumi in Azienda. La realizzazione conserva il guscio e le forme del passo precedente; non è una riproduzione pixel per pixel dei dati illustrativi.

Nessuna schermata Tracce, banco di prova, memoria, strumento dell'agente, account esterno o pubblicazione. Nessuna misura della qualità semantica di un modello reale. Non esiste una coda durevole separata: il flusso vive nel processo server, con recupero esplicito dell'esecuzione abbandonata. La sentinella dei passaggi sospetti rimane quella del passo 0.3, non una garanzia contro qualsiasi istruzione nascosta.

Il lucchetto PDF non viene recuperato automaticamente per età: un arresto nella breve sezione critica richiede pulizia a server fermo. Il limite di memoria dell'intero processo PDF a livello di sistema operativo rimane una configurazione necessaria prima della messa in rete, come nel passo precedente.

Nessuna modifica a `wiki/`, `AGENTS.md`, `CLAUDE.md`, `docs/design/`, `docs/plans/` o `designs/`. Nessun push, merge o pull request.


## Stato della consegna

Supabase lasciato attivo, con gli stessi sette contenitori iniziali: database, Storage, REST, Realtime, posta locale, Auth e proxy. Dopo le prove: zero aziende, utenti, documenti, oggetti Storage, messaggi, esecuzioni e righe di consumo; `final-state.log`. Nessun server di sviluppo o produzione di prova in ascolto sulle porte 3000 e 3001. Nessun modello, immagine Docker o software di sistema scaricato. Il collegamento del pacchetto locale è stato aggiornato con installazione offline, senza download.

`next-env.d.ts` coincide con la base; i tipi del database sono l'artefatto intenzionale delle migrazioni. Nessun file generato di build, credenziale, cattura o log viene incluso nei commit. Consegna per revisione del director e successiva verifica autorizzata dall'owner; nessuna pubblicazione.
