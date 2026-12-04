# Giro 13. Correzioni dopo il confronto con il giro 12

Il confronto parte da `a8fd265bb` e dai registri della rilettura del 3 dicembre. Tra le 36 prove Vitest note sul Mac, solo `passes every infra/compose/*.smoke.sh` ha lo stesso nome nel giro 13. Le altre 35 riguardano il banco Linux dei backup. Il caso Compose sul giro 12 si fermava perché mancava `dpkg`. Il giro 13 si fermava dopo, perché la prova tentava di eseguire il comando di pubblicazione verso il mirror dell’originale, escluso dalle decisioni del fork. Nessuno degli otto rossi del confronto largo PostgreSQL ha lo stesso nome delle sette prove larghe rosse il 3 dicembre. Il caso sulle prestazioni degli allegati era già comparso con lo stesso nome nella serie del database del giro 12. Il registro strutturale del giro 12 ha 24 nomi in comune con la verifica precedente del giro 13.

La testa ufficiale integrata è `a4cc9965c9c5fb3f504fefa39d0221a1c12abf41`, datata `2026-12-04T13:29:55+02:00`. Il commit `71903f58884ee920299e6fe40e28fd40a13c74ac` ha unito 545 commit ufficiali e risolto 283 conflitti. Il ramo remoto registrato alle 16:47 è avanzato di 31 commit fino a `ec6a69957`. La verifica riguarda la testa già unita.

## Correzioni

- La scelta del modello dell’agente convalida l’esatto collegamento aziendale, compresi i cambi del solo collegamento. Il giudice della chat di squadra usa quello scelto per l’agente. I banchi distinguono la lista dei fornitori del 4 dicembre dalla concessione del singolo modello.
- Lo schermo in sola lettura esclude i comandi e rifiuta una sessione cessata. Il rinnovo verifica la stessa sessione. Il passaggio esplicito a una nuova pagina mantiene il controllo sulle altre persone. L’avvio usa la sessione del lavoro in attesa soltanto quando il lavoro appartiene alla destinazione aperta dalla persona. Completato l’avvio, il pannello riceve il segnale di aggiornamento.
- Il risultato di un allegato già preso in carico si salva insieme al file e al messaggio. Se un altro tentativo chiude l’operazione, il tentativo in corso recupera quel risultato. Rimangono fuori i comandi per catturare direttamente lo schermo come allegato. Le prove PostgreSQL verificano il rifiuto, il caso di file illeggibile e la concorrenza fra tentativi.
- Il riepilogo dei consumi limita le chiamate collegate a lavori alle sole chat leggibili per intero. I consumi propri senza lavoro collegato restano visibili. Il banco delle valutazioni degli strumenti usa il gateway finto condiviso con gli altri test offline.
- Tornano EPUB nel selettore del desktop, il testo delle schede prodotto nelle chat fra agenti su telefono e il rifiuto del carattere NUL nella chiave che identifica un nuovo caricamento. Il limite di immagini produce una risposta che spiega come scegliere un modello diverso. La sessione di un computer già associato viaggia con il singolo turno, preservando il testo comune riutilizzato fra turni.
- La memoria segnala un fatto già presente senza riscriverlo. Gli strumenti nuovi hanno una classificazione per provenienza dei contenuti. La configurazione scritta con il vecchio nome dello strumento di ricerca a pagamento continua a disabilitare lo strumento che lo ha sostituito.

## Decisioni conservate

Il login MCP con OAuth e le chiavi personali rimangono attivi. Il catalogo segue la lista originale dei fornitori, con login e chiavi. Dentro Koala il titolare o gli amministratori collegano i modelli per l’azienda. Claude Code, OpenCode e Antigravity seguono il percorso originale nelle installazioni dedicate, con il blocco dal secondo utente attivo. Il gettone Claude Code è incluso. I profili per azienda in un server condiviso restano una scelta futura. Nell’importazione si bloccano i testi riconosciuti come chiavi e la chiave si inserisce a parte. Le memorie esterne e la loro ereditarietà da un vecchio collegamento rimangono escluse. L’archivio dei ticket, il sondaggio e la pagina prezzi dell’originale, l’iscrizione dell’agente d’accesso e l’avvio sul cloud dell’originale restano fuori. Le menzioni in un gruppo danno precedenza ai membri del gruppo. Le prove relative al computer usano dispositivi e credenziali simulati.

Le 23 proposte adottate sono nel [rapporto sulle novità](2026-12-04b-novita.md). Exact resta fuori dalle costruzioni e dai rilasci di Koala. La regola per ogni tabella Koala è nel [piano di trasferimento](2026-12-04c-trasferimento-spazi.md).

## Riscontri PostgreSQL prima della serie conclusiva

Il banco generale precedente ha superato entrambe le migrazioni e 3.400 prove su 3.411 nel confronto largo, con otto rossi e tre esclusi. La ripetizione mirata ha confermato sei prove sugli allegati e undici sui consumi. Le due valutazioni degli strumenti sono passate dopo aver collegato il gateway del banco offline. La durata di una concessione e la soglia per gli allegati sono già passate in isolamento su `dc1bbd099`. Nessuna modifica di questa ripresa ha cambiato quelle soglie.

## Verifica conclusiva

**PRONTO PER LA VERIFICA**

Le due serie complete hanno provato `b745e6c45`, una volta per ordine. La prima correzione aveva riportato l’istruzione di salvare in automatico nella memoria dell’agente. La prova Koala l’ha rilevata. Il commit `31241c773971c7f55ff9602cac0e5e045d3cec43` ripristina la regola sul salvataggio dei fatti durevoli e conserva l’indicazione sulle regole permanenti quando l’agente ha lo strumento `update_bot`. Lo stesso commit adegua il controllo Compose alla scelta di tenere escluso il mirror di pubblicazione dell’originale. Il banco esegue ancora tutti gli script locali, compreso quello che verifica l’avvio documentato con digest. La ripetizione finale copre i file interessati da queste due modifiche.

| Verifica                                                     | Esito                                                                                                                                 |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check --concurrency=2` e `pnpm lint`                   | 0 e 0 su `b745e6c45`.                                                                                                                 |
| Vitest in ordine normale                                     | 37.887 verdi, 2 rossi e 3.753 esclusi dalle condizioni dei banchi. Codice 1.                                                          |
| Vitest in ordine mescolato, seme `20261204`                  | Stessi conteggi e stessi due nomi. Codice 1.                                                                                          |
| Vitest dei file interessati da memoria e Compose             | 348 verdi in 12 file. Codice 0. I due rossi delle serie complete sono ora verdi. Biome sui due file TypeScript modificati, codice 0.  |
| Aggiornatore e sei controlli dell’installatore               | 274 prove dell’aggiornatore verdi. Controlli `pull-never`, `image-cleanup`, `curl-proxy`, `env-proxy`, `egress` e `key-notice` verdi. |
| PostgreSQL mirato, contenitore dedicato su `127.0.0.1:55713` | Entrambe le migrazioni verdi. 19 prove verdi in 3 file con il ruolo ristretto dell’app. Codici 0. Contenitore rimosso.                |
| `node --test --test-concurrency=1 scripts/checks/*.test.mjs` | 208 verdi e 28 rossi, senza esclusioni. Codice 1. Stessi nomi del controllo precedente.                                               |

Le 145 prove del confronto iniziale hanno un esito verde. Di queste, 101 passano con lo stesso titolo nelle due serie complete, 43 passano con titoli aggiornati e il controllo Compose passa nella ripetizione mirata. Anche la prova sulla memoria emersa nelle due serie complete passa nella ripetizione mirata. La [tabella nominale](</Users/matteolavoro/orca/artifacts/koala-manager/aggiornamenti-rakazo/2026-12-04d-prove/confronto-giro-12.md>) riporta per ogni prova se era già rossa nel giro 12, la correzione e il riscontro.

Le prove su login esterni e uso del computer hanno usato banchi e dati inventati. La verifica conclusiva del database riguarda i tre file modificati. I risultati larghi, il piano di trasferimento degli spazi e le prove PostgreSQL di migrazione con i livelli di accesso restano quelli del [rapporto precedente](2026-12-04c-rapporto.md). Questa ripresa ha usato le dipendenze presenti.

## Esiti rossi rimasti nei registri larghi

Due verifiche PostgreSQL di soglia sono passate in isolamento. Il confronto largo precedente resta registrato. Nella verifica finale sono stati ripetuti i tre file corretti. Le quattro nuove regole strutturali rilevano righe già presenti nel giro 12. Il registro strutturale ricomprende anche i 24 nomi già rossi nel giro 12.

| Serie       | Rosso                                                                                                                                | Già nel giro 12 | Corretto |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------- | -------- |
| PostgreSQL  | operator access grant > reports the requested tier's own expiry                                                                      | no              | no       |
| PostgreSQL  | independent review performance with 2,000 chats and partial history > reads artifacts with partial history within its indexed budget | sì              | no       |
| Strutturale | Depot's pull request test workflow is the one GitHub runs on main                                                                    | sì              | no       |
| Strutturale | Kubernetes computers use the published Compose image repository                                                                      | sì              | no       |
| Strutturale | admin-ui-only-in-admin-pages: no file is above its baseline                                                                          | no              | no       |
| Strutturale | core keeps no loose source files beside its barrel                                                                                   | sì              | no       |
| Strutturale | max-file-lines: no file is above its baseline                                                                                        | sì              | no       |
| Strutturale | no folder holds more than 40 code files, or its frozen count                                                                         | sì              | no       |
| Strutturale | no-control-height-classes: no file is above its baseline                                                                             | sì              | no       |
| Strutturale | no-direct-rpc-in-mobile-screens: no file is above its baseline                                                                       | sì              | no       |
| Strutturale | no-em-dash-copy: no file is above its baseline                                                                                       | sì              | no       |
| Strutturale | no-hand-error-text: no file is above its baseline                                                                                    | no              | no       |
| Strutturale | no-hand-rolled-retry: no file is above its baseline                                                                                  | sì              | no       |
| Strutturale | no-hand-rolled-save-state: no file is above its baseline                                                                             | sì              | no       |
| Strutturale | no-hand-styled-headings: no file is above its baseline                                                                               | no              | no       |
| Strutturale | no-hand-timed-speed-assertions: no file is above its baseline                                                                        | sì              | no       |
| Strutturale | no-inline-deadline-signal: no file is above its baseline                                                                             | sì              | no       |
| Strutturale | no-json-column-cast: no file is above its baseline                                                                                   | sì              | no       |
| Strutturale | no-local-async-test-helpers: no file is above its baseline                                                                           | sì              | no       |
| Strutturale | no-middot-join: no file is above its baseline                                                                                        | sì              | no       |
| Strutturale | no-native-select-in-web: no file is above its baseline                                                                               | sì              | no       |
| Strutturale | no-raw-sleep: no file is above its baseline                                                                                          | sì              | no       |
| Strutturale | no-raw-timers-and-listeners-in-components: no file is above its baseline                                                             | sì              | no       |
| Strutturale | no-rpc-error-in-catch: no file is above its baseline                                                                                 | sì              | no       |
| Strutturale | no-silent-catch: no file is above its baseline                                                                                       | sì              | no       |
| Strutturale | no-vendor-names-outside-adapters: no file is above its baseline                                                                      | sì              | no       |
| Strutturale | no-wait-for-timeout: no file is above its baseline                                                                                   | sì              | no       |
| Strutturale | relative imports stay inside their own package                                                                                       | sì              | no       |
| Strutturale | saved-is-a-toast: no file is above its baseline                                                                                      | no              | no       |
| Strutturale | subscription descriptors retain existing translation keys                                                                            | sì              | no       |
