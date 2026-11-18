# Koala Manager — fornitori di memoria esterni

Base locale `f14e7b19a`. In **Note e regole** restano i documenti condivisi e, quando abilitato, il collegamento ai fogli. La web app non interroga più il catalogo dei fornitori né la configurazione salvata. Sul telefono la web app usa lo stesso pannello. Il client nativo non aveva questa sezione.

Per impostazione predefinita l’API restituisce un elenco vuoto e nessuna connessione. Creazione, modifica con prova di connessione, cambio di ambito e disconnessione restituiscono `403 FORBIDDEN` prima di accedere ai dati, alle chiavi o alla rete. Anche la modifica dell’ambito esterno di un singolo agente viene rifiutata. Il consenso alla condivisione dei dati e il risolutore usato da turni, routine e lavori in coda ignorano i record già salvati. Nessuna migrazione. Le righe e le chiavi rimangono al loro posto.

L’opzione amministrativa `KOALA_EXTERNAL_MEMORY_PROVIDERS` è spenta quando è assente. Solo il valore letterale `true`, impostato nell’ambiente di API e worker, riabilita i fornitori e la loro API dopo il riavvio. Questo riattiva anche le connessioni già salvate. I manifesti Compose di sviluppo, produzione e immagini inoltrano la stessa opzione a entrambi i processi con valore predefinito `false`. Il pannello rimane dedicato alle note. La memoria condivisa tramite `KOALA_SPACE_MEMORY_MCP_URL` è indipendente.

## File interessati

- Web e guida utente — `Shell.tsx`, `shell-overlays.tsx`, `SettingsOverlay.tsx`, `MemorySettingsOverlay.tsx` e `docs/memory.md`. Aggiornati i test dei pannelli, le fixture `marketing-shots.tsx` e `tool-activity.tsx` e le prove Playwright in `settings-shell.spec.ts`.
- API e runtime — `routes/memory.ts`, `routes/bots.ts`, `integrations/memory-provider-config.ts`, `account/ai-consent.ts` e `adapters/src/memory/memory-provider-factory.ts`, con le rispettive prove di rifiuto, consenso e connessione.
- Installazione — `infra/compose/docker-compose.yml`, `docker-compose.prod.yml` e `docker-compose.images.yml` dichiarano l’opzione nell’ambiente condiviso dei servizi.
- PostgreSQL — `runtime/pi-offline.postgres.test.ts` osserva le query del pool usato dal turno. La stessa prova scrive e rilegge il record di controllo per accertare che l’osservazione funzioni. `product/agent-import.postgres.test.ts` importa un’esportazione Grok Bot sintetica e rilegge il suo `MEMORY.md` tramite l’API.

## Verifiche

I due gruppi unitari mirati hanno superato 268 e 134 prove. Comprendono configurazione e strumenti MCP di spazio, note, fogli, pagina Memoria, mappa, ricevute e importazione. In Chrome, **Note e regole** è visibile a 390 e a 1280 pixel senza controlli o richieste per i fornitori esterni. Su PostgreSQL 18, le prove del turno e delle ricevute hanno superato 22 casi. Il turno completa due operazioni locali senza leggere la configurazione salvata. Le chiamate RPC di modifica ricevono il rifiuto anche quando provengono dal titolare dello spazio. Il gruppo che comprende il percorso Grok Bot e il turno reale ha superato tutte le 17 prove. Il controllo dei tipi ha superato tutti i 24 task. Le 14 prove degli elenchi di variabili Compose passano su sviluppo, immagini e produzione, anche con la variante Docker.

Sul candidato `16aa69bf5`, `verifica.sh` ha superato installazione, tipi, lint e tutti e sei i controlli dell’installatore. Vitest ha contato 31.181 passate, 24 fallite e 2.573 saltate in ciascuno dei due ordini. Su macOS si sono verificati solo gli errori Linux attesi in `backup-scripts.test.ts` e `compose-installer-smoke.test.ts`. Nell’aggiornatore sono passate 247 prove su 248, con la sola eccezione del controllo Linux `apt-security`.

`verifica-db.sh` ha superato tutte le fasi nella ripetizione completa. Su PostgreSQL 18 sono passate **2.283 prove in 239 file**, più 250 e 645 nelle due serie supplementari. Nel primo giro la lettura di 200 agenti in `koala-access-barrier.postgres.test.ts` aveva superato il limite di 10 ms con 11,031 e 11,367 ms. La stessa prova è passata tre volte in isolamento e nei due controlli conclusivi con 7,110 e 7,503 ms. La soglia è rimasta a 10 ms.

I registri conclusivi sono nelle cartelle degli artefatti `aggiornamenti-rakazo/fornitori-memoria-20261118/verifica-finale/` e `postgres-finale/`.
