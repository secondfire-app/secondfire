# Passo 0.2 — Aspetto del prodotto e officina degli agenti

Data: 13 novembre 2026. Ramo: `matteoeusebi/koala-manager-fase0-fondamenta`.
Base trovata: `02f5f9d`, successiva a `64371e1`. Commit dell’implementazione verificata: `dea4cae1b8deffbcd7b41e6767e17d3d4de92be7`; il commit di questo rapporto normalizza anche una riga vuota finale della nuova migrazione, senza modifiche funzionali.

## Esito

**Implementazione locale completata: 186 prove superate**, composte da 49 unità, 128 prove sul database reale e 9 percorsi browser. Nessuna prova finale fallita o saltata. Copertura di `packages/core`: 100% su istruzioni, rami, funzioni e righe. Lint, TypeScript, build, controllo SQL, advisors e controllo degli asset pubblici terminano con codice 0.

Il risultato è consegnato al coordinatore per la rilettura. Nessun push, merge, PR o pubblicazione. Nessun sottoagente avviato.

## Parte A — Residui di sicurezza

Le tre migrazioni preesistenti sono rimaste inalterate. Le correzioni sono nella nuova `20261113111512_phase02_security.sql`.

| Residuo | Correzione e prova |
| --- | --- |
| Prima password senza invito accettato | `choosePassword` e `/invito/password` verificano almeno un’appartenenza oltre al segnaposto. Il trigger `guard_first_password` rifiuta anche una chiamata diretta ad Auth senza appartenenza. Prova iniziale fallita: Auth accettava la password; prova finale riuscita. Nel browser, dopo la revoca, l’accettazione fallisce e `/invito/password` porta all’errore di invito. |
| Utente orfano dopo revoca | `clean_revoked_invitee` blocca la riga Auth ed elimina l’utente invitato mai confermato solo in assenza di appartenenze e altri inviti non scaduti. Prova iniziale: l’utente restava. Provati anche i casi che devono conservarlo: altra appartenenza e altro invito pendente. Il commento della revoca ora descrive questa eliminazione. |
| Segnaposto residuo | La cancellazione di `private.pending_passwords` avviene nella stessa transazione dell’aggiornamento della password Auth. Non serve una seconda chiamata: rimossi `first_password_saved` e relativo codice applicativo. La conferma iniziale dell’invito, quando Auth genera una password casuale, non consuma il segnaposto. Provati salvataggio, assenza del segnaposto, invito successivo senza nuova password e invito a un account già confermato. |
| Corsa sul capo reparto | `guard_department_head` usa `FOR UPDATE` sulla corretta appartenenza. La prova mantiene aperta la retrocessione e avvia la nomina concorrente: prima restava un capo con ruolo `member`; ora la nomina attende e viene rifiutata. Il test usa una sola Promise per la richiesta, evitando la riesecuzione di un thenable Supabase. |
| Messaggio della retrocessione | Codice distinto `KM003`, tradotto esattamente in «Togli prima l’incarico di capo reparto». `KM001` resta riservato alla nomina non consentita. Unità inizialmente rossa, poi verde. |
| Copertura RLS | Ogni espressione non nulla di `USING` e `WITH CHECK` deve richiamare `private.is_member`, `private.company_role`, `private.can_manage_agents` oppure `auth.uid()`. L’elenco delle eccezioni è esplicito e vuoto. Le stringhe SQL vengono escluse prima della ricerca: il testo letterale `'auth.uid()'` non vale come chiamata. Provati `1 = 1`, controllo non nullo, solo ruolo letterale e altre espressioni prima non rilevate. È una sentinella strutturale, affiancata alle prove funzionali di isolamento; non pretende di dimostrare logicamente qualsiasi espressione SQL. |
| Prove mancanti | Aggiunte rimozione di un capo dall’azienda con eliminazione delle assegnazioni, retrocessione dopo rimozione dell’incarico, invito a un account confermato e due cancellazioni concorrenti di titolari. Questi comportamenti già corretti sono passati al primo giro; non viene rivendicata una correzione inesistente. |

## Parte B — Aspetto

- Valori dei disegni riportati in `tokens.css`, collegati alle variabili Tailwind e ai componenti. Colori, caratteri, spaziature, misure, raggi e bordi stanno negli stili centrali; nessun colore o misura arbitraria nei componenti applicativi.
- Geist dal pacchetto ufficiale `geist@1.9.2`, versione esatta nel manifest e nel lockfile, tramite `geist/font/sans`. I file del carattere sono serviti dall’app.
- Tema soltanto chiaro, senza ombre e senza punti di separazione nei testi. Accesso, invito, recupero password, guscio, Azienda e Agenti usano lo stesso tema.
- Barra laterale con selezione della voce corrente, squadra virtuale e selezione dell’azienda in basso. Agenti, Prove e Tracce sono assenti senza il permesso; anche gli indirizzi diretti sono protetti.
- Stati vuoti espliciti; confini di caricamento, stato «Attendi…», errori italiani e conferme con dialoghi nativi. Fuoco da tastiera visibile, etichette associate ai campi, messaggi con `alert`/`status`.
- L’anteprima dell’invito mostra azienda, invitante, ruolo, email e scadenza. La lettura privilegiata rimane in un modulo `server-only`, filtrata per identificativo, email verificata della sessione e scadenza. Una prova browser verifica il rifiuto per un altro account e per un invito scaduto. Non è stata allargata la lettura RLS generale degli inviti.

### Confronto visivo eseguito

Sono stati aperti e guardati i cinque PNG locali richiesti prima della costruzione. Chrome locale è stato poi aperto realmente da Playwright; le catture sono state aperte e confrontate visivamente con i PNG. I file restano ignorati da git in `.local/fase-0-2/`.

| Disegno | Cattura | Differenze rimaste |
| --- | --- | --- |
| `f0-01-accesso.png` | `accesso.png`, 1440 × 960 | Stessa scheda da 440 px e posizione superiore a 220 px, stessi colori e carattere. Campi vuoti; nessun collegamento «Password dimenticata?» perché il recupero non esiste nel passo 0.1. Testo inferiore e distanze verticali adattati al modulo funzionante. Marchio SVG ricostruito, con piccoli scarti rispetto al disegno. |
| `f0-01b-invito.png` | `invito.png`, 1440 × 960 | Scheda nella posizione del disegno. Nome azienda, invitante e scadenza arrivano dai dati. Non ci sono campo nome/cognome e reparto dell’invito: non fanno parte del flusso dati esistente e non sono stati aggiunti al modello. La password richiede 12 caratteri, come nel passo 0.1, invece dei 10 illustrativi. Gli indirizzi lunghi delle fixture cambiano gli a capo. |
| `f0-02-guscio.png` | `guscio.png`, 1440 × 960 | Barra da 260 px, intestazione da 76 px, squadra e azienda in basso. Chat e stanze restano «In arrivo» per mandato: non sono stati simulati messaggi o conversazioni. La cattura mostra il collega senza permesso, quindi tre voci sono assenti. Per più aziende si usa un select accessibile anziché il menu flottante illustrato. |
| `f0-03-azienda.png` | `azienda.png`, cattura completa da viewport 1440 × 960 | Persone e reparti a sinistra, invito nel pannello da 372 px a destra. La colonna aggiuntiva del permesso, le email, il salvataggio esplicito e i controlli espandibili aumentano l’altezza delle righe. Ruolo e reparto condividono una colonna. Il modulo di creazione reparto e le assegnazioni sono operativi e occupano più spazio dei riquadri statici. Non aggiunti nome/cognome e reparto al modulo d’invito. |
| `f0-04-agenti.png` | `agenti.png`, cattura completa da viewport 1440 × 960 | Elenco a sinistra, scheda a destra con istruzioni e versioni affiancate. Salvataggio, scelta del livello e nota occupano più altezza del testo statico. Le versioni sono interi progressivi (1, 2), non le etichette illustrative 1.4/1.5. Documenti e Prove sono «In arrivo», senza risultati inventati. Un solo agente nelle fixture; gli stati delle versioni sono nella scheda. |

Sono presenti anche `agenti-mobile.png`, `azienda-operazioni.png` e `.local/company-mobile.png`. Le prove a larghezza 390 px confermano l’assenza di scorrimento orizzontale su Agenti e Azienda. La barra passa sopra il contenuto; la pagina può scorrere verticalmente. Non è stato eseguito un confronto automatico pixel per pixel né un audit completo con lettore di schermo.

## Parte C — Officina

Schema nella nuova `20261113111658_agent_workshop.sql`:

- `agents`: azienda, nome, ruolo, descrizione, origine, creatore, date. Le API di questo passo creano soltanto `custom`.
- `agent_versions`: azienda, agente, numero progressivo, istruzioni, livello `standard`/`advanced`, stato, nota, creatore e pubblicazione.
- RLS su entrambe le tabelle. Chi non gestisce gli agenti può selezionare soltanto identificativi di ambito, nome, ruolo e descrizione di schede pubblicate. Le istruzioni e ogni riga di versione restano invisibili. Le colonne di metadati della scheda non sono concesse alle API ordinarie.
- `memberships.can_manage_agents` è indipendente dal ruolo tecnico. Il titolare ha sempre il permesso effettivo. Titolare e amministratore lo concedono agli altri; un amministratore non se lo concede da solo. Quest’ultimo vincolo interpreta letteralmente «agli altri» dell’incarico ed è provato prima in rosso e poi in verde.
- Gli indici parziali impongono una sola bozza e una sola pubblicata per agente. Il trigger conserva immutabili identità e contenuto pubblicato/precedente, anche con aggiornamenti diretti. Le colonne di stato non sono scrivibili dal client.
- Creazione bozza, pubblicazione e ritiro bloccano la riga agente. La nuova bozza copia la pubblicata e prende il numero successivo; richieste concorrenti restituiscono la stessa bozza. Pubblicazione e ritiro spostano entrambe le versioni nella stessa transazione.
- `private.release_agent_version` è l’unico percorso di cambio della versione in uso. Chiama `private.agent_version_can_publish` prima della modifica. Nel passo 0.2 il controllo consente sempre; una prova lo sostituisce con un rifiuto dentro una transazione annullata, verificando che la pubblicata resti presente.
- Nessuna cancellazione delle versioni, neppure tramite cascata dalla cancellazione dell’azienda con la chiave di servizio. La pulizia delle sole fixture disabilita temporaneamente quel trigger in una transazione del proprietario del database locale, lo riabilita prima del commit e non espone questa possibilità all’app.

L’interfaccia permette creazione con soli nome e ruolo, salvataggio della bozza, scelta del livello, lettura delle versioni, pubblicazione e ritiro con conferma. Il browser ha verificato versione 1, versione 2, ritorno alla 1, copia delle istruzioni, salvataggio del livello Avanzato, concessione/revoca del permesso e vista del collega con soli nome e ruolo nella squadra.

## Comandi e risultati

Tutti i conteggi seguenti sono letti dalle uscite effettive. I log completi locali sono in `.local/fase-0-2/`, ignorati da git. I giri in rosso di sviluppo sono riportati separatamente; nessun comando richiesto resta con un esito finale diverso da zero.

### Ultimo giro completo

| Comando | Codice | Risultato |
| --- | --- | --- |
| `pnpm db:reset` | 0 | Cinque migrazioni applicate da zero; `reset-final-2.log` |
| `pnpm db:types` | 0 | Tipi rigenerati dal database locale; `types-final.log` |
| `pnpm lint` | 0 | Nessun errore o avviso; `lint-final.log` |
| `pnpm typecheck` | 0 | Tre pacchetti, route Next, script e prove; `typecheck-final.log` |
| `pnpm test` | 0 | 2 file, **49 prove**; istruzioni 39/39, rami 23/23, funzioni 7/7, righe 35/35; `unit-final.log` |
| `pnpm test:db` | 0 | 9 file, **128 prove**; `db-final.log` |
| `pnpm test:e2e` | 0 | **9 prove**, nessuna saltata, 36,5 secondi; `e2e-final.log` |
| `pnpm build` | 0 | Compilazione completata, 9 route più proxy, generazione 9/9; `build-final.log` |
| `supabase db lint --local` | 0 | `No schema errors found`; `sql-lint-final.log` |
| `supabase db advisors --local --type all --level warn --fail-on error` | 0 | `No issues found`; `advisors-final.log` |
| `pnpm exec tsx scripts/with-local-env.ts tsx scripts/check-client-secrets.ts` | 0 | **18 asset pubblici**, nessuna chiave di servizio; `client-secrets.log` |

### Giri precedenti dei comandi richiesti

| Comando / log, in ordine di esecuzione per comando | Codice | Risultato e seguito |
| --- | --- | --- |
| `pnpm test`, `unit-red.log` | 1 | 1 fallita, 35 riuscite: mancava il messaggio `KM003`; corretto |
| `pnpm test`, `unit-2.log` | 0 | 49 riuscite, copertura 100% |
| `pnpm test:db`, `a-red.log` | 1 | 5 fallite, 96 riuscite, 101 totali: prima password, orfano, segnaposto, corsa e codice del capo |
| `pnpm test:db`, `a-green.log` | 0 | 8 file, 106 riuscite dopo le correzioni A |
| `pnpm test:db`, `c-db.log` | 1 | 106 riuscite, 18 saltate, suite agenti fallita in preparazione: l’inserimento multiplo inviava null per il permesso omesso; fixture corretta con booleani espliciti |
| `pnpm test:db`, `c-db-2.log` | 0 | 9 file, 124 riuscite |
| `pnpm typecheck`, `typecheck-1.log` | 2 | Cast del risultato SQL e valori nullabili del collegamento d’invito; corretti |
| `pnpm typecheck`, `typecheck-2.log` | 0 | Tutti i pacchetti e le prove |
| `pnpm typecheck`, `typecheck-3.log` | 2 | Generico incompatibile della fixture Playwright; corretto |
| `pnpm typecheck`, `typecheck-4.log` | 0 | Tutti i pacchetti e le prove |
| `pnpm lint`, `lint-1.log` e `lint-2.log` | 0, 0 | Nessun errore o avviso |
| `pnpm test:e2e`, `e2e-1.log` | 1 | 2 fallite, 6 non eseguite: cattura/fuoco prima del caricamento e indicatore di sviluppo Next sopra il pulsante Esci; attesa esplicita e indicatore disabilitato |
| `pnpm test:e2e`, `e2e-2.log` | 1 | 1 riuscita, 1 fallita, 6 non eseguite: il primo file chiudeva la connessione SQL condivisa; chiusura spostata in fixture per worker |
| `pnpm test:e2e`, `e2e-3.log` | 0 | 8 riuscite; avviso di idratazione causato dalla cattura che nascondeva il cursore prima dell’idratazione; impostato `caret: 'initial'` |
| `pnpm test:e2e`, `e2e-4.log` | 0 | 8 riuscite; avviso di chiavi duplicate per campi vuoti; chiavi distinte per campo |
| `pnpm test:e2e`, `e2e-5.log` | 0 | 9 riuscite, aggiunta la prova dell’anteprima riservata |
| `pnpm db:reset`, `reset-a.log` | 0 | Quattro migrazioni, parte A |
| `pnpm db:reset`, `reset-c.log` e `reset-final.log` | 0, 0 | Cinque migrazioni in ciascun giro |
| `pnpm db:types`, `types-a.log` e `types-c.log` | 0, 0 | Tipi rigenerati nei due passaggi |

Ulteriori esecuzioni mirate, prima delle rispettive correzioni:

- `pnpm exec vitest run --config vitest.db.config.ts tests/db/policy-coverage.test.ts`: codice **1**, 4 fallite e 1 riuscita (`coverage-red.log`).
- `pnpm exec tsx scripts/with-local-env.ts vitest run --config vitest.db.config.ts tests/db/agents.test.ts`: codice **1**, suite non avviabile e 18 saltate per colonna non ancora presente (`agents-red.log`). Questa prova dimostra l’assenza della funzionalità, non ciascuna regola separatamente.
- Lo stesso comando, `self-grant-red.log`: codice **1**, 1 fallita e 18 riuscite, concessione a sé dell’amministratore ancora possibile.
- Lo stesso comando, `delete-history-red.log`: codice **1**, 1 fallita e 19 riuscite, cancellazione dello storico per cascata ancora possibile.
- `supabase db lint --local` e `supabase db advisors --local --type all --level warn --fail-on error`, primo giro: entrambi **0**, nessun problema.
- `pnpm --filter @koala/web add geist --save-exact`: **0**, aggiunto un pacchetto, `geist@1.9.2`.
- `supabase migration new phase02_security` e `supabase migration new agent_workshop`: entrambi **0**, create le sole due migrazioni nuove.
- `git diff --check` ha rilevato uno spazio finale in una prova; il controllo dell’indice ha poi rilevato una riga vuota finale nella migrazione nuova. Entrambi normalizzati; il controllo finale è pulito.

## Stato lasciato e limiti

- Supabase era attivo su Colima e resta attivo con gli stessi cinque contenitori: database, REST, Auth, Mailpit e Kong. Nessun server di sviluppo in ascolto sulla porta 3000.
- Query finale: **0 aziende, 0 utenti Auth, 0 segnaposto, 0 agenti, 0 versioni**. Le fixture sono state eliminate. Il trigger di protezione dello storico è riabilitato.
- `apps/web/next-env.d.ts` ripristinato dopo i comandi Next. Nessun PNG aggiunto al repository. Nessuna modifica a `wiki/`, `AGENTS.md`, `CLAUDE.md`, `docs/design/`, `docs/plans/` o `designs/`.
- Nessun account, acquisto, servizio ospitato, chiave esterna, dato reale o software di sistema installato. L’unica dipendenza aggiunta è il pacchetto del carattere. Nessuna chiamata a modelli.
- Chat, stanze, documenti, prove, tracce e catalogo operativo non sono stati costruiti. La lettura e il salvataggio delle istruzioni non eseguono un agente.
- Restano espressamente fuori incarico conferma dell’email, protezione del collegamento `auth/confirm` e prova a tempo di `secure_password_change`, da chiudere prima della messa in rete.
- Provato Chrome locale, con viewport desktop e mobile; non Safari, Firefox o dispositivi fisici. Non provati servizi remoti, produzione o banco di prova del passo 0.6.
- La rilettura indipendente resta al coordinatore, come da mandato. Questo rapporto non la sostituisce.

Documentazione primaria consultata: [RLS Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security), [changelog Supabase](https://supabase.com/changelog.md), [Geist ufficiale](https://vercel.com/font). API e opzioni effettivamente usate sono state controllate anche nelle dipendenze installate e nell’aiuto della CLI locale, rimasta alla versione 2.122.0.
