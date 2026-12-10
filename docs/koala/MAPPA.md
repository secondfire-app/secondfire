# Mappa di Koala Team

Koala Team usa Rakazo come base. Le API montano le funzioni Koala da `packages/koala-pilot`. `packages/koala-brand` contiene risorse, disegni e testi condivisi. `apps/koala-pilot` contiene pagine web, preset e verifiche dei pacchetti. Electron ospita lo stesso renderer web. Expo riusa contratti e logica condivisa e tiene i componenti nativi Koala nei file indicati sotto. Exact segue le proprie istruzioni e resta fuori dalle modifiche funzionali di questa mappa.

Il commit in [ORIGINALE](ORIGINALE) identifica l’ultima base Rakazo già unita. I percorsi di questa mappa partono dalla radice Git. I riferimenti `wiki/decisioni.md` e `wiki/aggiornamenti-rakazo.md` sono nella wiki separata del progetto Koala Manager.

## Aggiungere una funzione

1. Assegna un identificativo breve e stabile. Crea una sezione con intestazione ``## `identificativo` — Nome`` e indica risultato per l’utente, file Koala, agganci, attivazione, migrazioni, comando di prova e decisioni.
2. Metti il codice nuovo in file Koala e riusa i punti di estensione dell’originale. Tieni comune ciò che serve a web, Electron e Expo.
3. Lascia nei file dell’originale solo agganci corti. Metti `KOALA: <identificativo>` vicino a ciascun aggancio, nella sintassi del file. In TypeScript puoi usare anche un commento `// KOALA: <identificativo>` a fine riga. Registra i formati senza segni nella tabella delle eccezioni con percorso, funzione e motivo.
4. Aggiorna la mappa nello stesso commit. Sotto `### File Koala` usa una voce Markdown per percorso con il percorso tra apici inversi. Il controllo verifica questi percorsi in Git.
5. Dopo il commit esegui `pnpm koala:check-map` e le prove delle funzioni toccate. Il controllo legge solo `HEAD`.

## Unire una versione dell’originale

1. Su un ramo locale di integrazione, individua il nuovo commit Rakazo. Confrontalo con `ORIGINALE` per vedere anche le modifiche a monte.
2. Unisci il commit a Koala. Per ogni conflitto, cerca `KOALA:` nel file e leggi la sezione della funzione. Conserva l’aggancio nel nuovo punto di estensione e aggiorna percorso e motivo nella mappa se si sposta. Per cataloghi e lockfile parti dall’originale aggiornato, poi riapplica le voci Koala o rigenera i file.
3. Scrivi in `docs/koala/ORIGINALE` il commit Rakazo appena unito. Registra il riferimento e la mappa nella stessa integrazione, poi esegui `pnpm koala:check-map` sul risultato salvato. Risolvi ogni errore prima di dichiarare l’unione pronta.
4. L’automazione notturna deve conservare la cronologia necessaria a leggere il commit Rakazo, aggiornare `ORIGINALE`, eseguire il controllo dopo il commit e riferire risultato, righe e conflitti residui. L’unione e l’installazione restano due operazioni. La conferma per installare è dell’owner.

Il controllo confronta il commit con l’originale usando il diff senza contesto. Ogni blocco testuale deve avere un segno al suo interno o entro tre righe dai suoi bordi, salvo le eccezioni in tabella. Per un blocco di sole cancellazioni, la distanza si misura dalle righe che ora affiancano il punto rimosso. Tre righe coprono anche i segni posti prima di un’espressione su più righe.

Il conteggio esclude le righe che contengono solo un segno e include le righe di codice con un segno a fine riga. Per ciascuna riga usa il segno precedente nel blocco o il primo del blocco. Se il segno è fuori dal blocco, applica lo stesso criterio ai segni entro tre righe. Le eccezioni usano la funzione indicata in tabella. Git non dà un conteggio di righe per i binari, e la ripartizione tra funzioni è una stima per posizione.

## Funzioni

- Accesso e dati: [ospiti](#ospiti--ospiti-e-membri-interni), [livelli](#livelli--livelli-dei-dati-e-approvazioni), [chiavi-programmi](#chiavi-programmi--chiavi-per-altri-programmi).
- Agenti e lavoro: [modelli-concessi](#modelli-concessi--modelli-aziendali-e-consumi), [computer-privato](#computer-privato--computer-privato-o-di-squadra), [pratiche](#pratiche--pratiche-e-inviti), [progetti](#progetti--progetti-e-documenti), [squadre](#squadre--squadre-e-ruoli), [memoria](#memoria--appunti-e-memoria), [johnny](#johnny--johnny-e-officina).
- Interfaccia: [voce-locale](#voce-locale--voce-e-dettatura), [marchio](#marchio--marchio-e-aspetto), [traduzioni](#traduzioni--italiano), [guida-aggiornamenti](#guida-aggiornamenti--guida-e-novità), [pagine](#pagine--apertura-dei-pannelli).
- Manutenzione: [installazione](#installazione--installazione-e-servizi), [distribuzione](#distribuzione--pacchetti-per-telefono-e-computer), [collaudo](#collaudo--prove-di-prodotto), [mappa](#mappa--mappa-e-controllo), [eccezioni](#eccezioni).

## `mappa` — Mappa e controllo

Chi lavora su Koala Team trova funzioni, agganci e prove partendo dalle istruzioni del repository.

**Attivazione.** Nessun interruttore. Git deve avere il commit in `ORIGINALE`.

**Migrazioni.** Nessuna.

**Prove.** `node --test scripts/checks/koala-map.test.mjs`, poi `pnpm koala:check-map` sul commit.

**Decisione.** Richiesta del 10/12/2026 di registrare le differenze e tenere le funzioni separate. La wiki del progetto, `wiki/decisioni.md`, registra il 09/12/2026 la regola di seguire l’originale.

### File Koala

- `docs/koala-nuovo/agganci.md`
- `docs/koala-nuovo/funzioni.md`
- `docs/koala/`
- `scripts/checks/koala-map.test.mjs`
- `scripts/koala/check-map.mjs`

### Agganci nell’originale

- `AGENTS.md` — Rende la mappa il punto di partenza per tutti i modelli.
- `apps/exact/AGENTS.md` — Rimanda alle regole Koala fuori dal blocco rigenerato da Exact.

`CLAUDE.md` importa le istruzioni della radice e `apps/exact/CLAUDE.md` è un collegamento ad `apps/exact/AGENTS.md`.

## `installazione` — Installazione e servizi

Chi installa Koala può limitare iscrizioni, app dello spazio e servizi dell’originale dal preset.

**Attivazione.** `KOALA_PILOT=1` monta route e menu. Il preset chiude l’iscrizione con `SIGNUPS_ENABLED=false`, spegne messaggistica, Bot Access e posta di marketing con `MESSAGING_ENABLED=false`, `BOT_ACCESS_ENABLED=false` e `MARKETING_EMAIL_ROUTES_ENABLED=false` e nasconde posta, calendario e raccolte con `KOALA_DISABLED_WORKSPACE_APPS`.

**Migrazioni.** Il pacchetto pilota include le migrazioni elencate nelle rispettive funzioni. L’installazione le affianca a quelle dell’originale tramite `RAKAZO_DB_PACKAGE_DIR`. Vedi [passaggio](../koala-nuovo/passaggio.md) e [preparazione del database di prova](../koala-nuovo/rapporto-prova.md).

**Prove.** `pnpm exec vitest run apps/api/src/account/onboarding.test.ts apps/api/src/auth/auth-capabilities.test.ts packages/adapters/src/server/messaging-startup.test.ts packages/koala-pilot/src/runtime.test.ts`.

**Decisione.** Wiki `decisioni.md`, 08/12/2026, «Strada A». Si conserva il codice dell’originale e si spegne dalla configurazione ciò che il pilota non usa.

### File Koala

- `apps/api/src/auth/auth-capabilities.test.ts`
- `apps/koala-pilot/check-egress.mjs`
- `apps/koala-pilot/deployment.sh`
- `apps/koala-pilot/docker-compose.pilot.yml`
- `apps/koala-pilot/server-dockerfile.mjs`
- `packages/adapters/src/server/messaging-startup.test.ts`
- `packages/koala-pilot/package.json`
- `packages/koala-pilot/src/runtime.test.ts`
- `packages/koala-pilot/src/runtime.ts`

### Agganci nell’originale

- `apps/api/src/account/onboarding.test.ts` — Prova le scelte iniziali e le lettere consecutive a posta spenta.
- `apps/api/src/account/onboarding.ts` — Toglie la scelta della posta dal primo ingresso quando è spenta.
- `apps/api/src/app.ts` — Monta route, menu, controlli del runtime e stato dei servizi; rispetta gli interruttori di posta e Bot Access.
- `apps/api/src/auth/auth-capabilities.ts` — Espone ai client la disponibilità dell’iscrizione.
- `apps/api/src/auth/request-session.ts` — Limita l’accesso allo spazio e monta le route autenticate del pilota; protegge l’account Johnny.
- `apps/api/src/routes/account.ts` — Impedisce l’uso delle app dello spazio spente dall’installazione.
- `apps/api/src/routes/context.ts` — Esclude gli ospiti da ticket, calendario e raccolte; filtra i modelli concessi e applica gli interruttori delle app.
- `apps/api/src/routes/shared.ts` — Filtra le funzioni sperimentali dello spazio in base all’installazione.
- `apps/mobile/app/sign-in.tsx` — Mostra i testi Koala all’accesso e rispetta l’iscrizione chiusa.
- `infra/compose/docker-compose.images.yml` — Propaga gli interruttori dell’installazione all’API.
- `infra/compose/docker-compose.prod.yml` — Propaga gli interruttori dell’installazione all’API.
- `infra/compose/docker-compose.topology.yml` — Propaga gli interruttori dell’installazione all’API.
- `infra/compose/docker-compose.yml` — Propaga gli interruttori dell’installazione all’API.
- `packages/adapters/src/server/server-foundation.ts` — Rispetta l’interruttore della messaggistica alla costruzione del server.

## `livelli` — Livelli dei dati e approvazioni

I membri classificano i documenti e possono approvare consegne ammesse, mentre il materiale Riservato resta nell’azienda.

**Attivazione.** `KOALA_PILOT=1`, pagina Livelli e approvazioni. Le destinazioni di consegna ammesse si configurano con `KOALA_PILOT_DELIVERY_URLS`. La voce per i fili Riservati segue [la regola locale](#voce-locale--voce-e-dettatura).

**Migrazioni.** `20270130020000_koala_data_levels`, `20270130030000_koala_approvals_and_keys` e `20270130100000_koala_document_level_insider`.

**Prove.** `pnpm exec vitest run apps/web/src/pages/koala-workspace.test.tsx apps/api/src/meetings/meeting-koala.test.ts packages/adapters/src/runtime/context/koala-history-compaction.test.ts packages/adapters/src/runs/tools/run-tools-integrations.test.ts packages/adapters/src/runs/tools/run-tools-memory.test.ts packages/adapters/src/memory/koala-conversation-memory.test.ts`. Il [collaudo PostgreSQL](#collaudo--prove-di-prodotto) copre i vincoli con il login applicativo.

**Decisione.** Wiki `decisioni.md`, 09/12/2026, memoria e Riservato. Il modello e le sue riserve devono girare sul server aziendale per leggere dati Riservati.

### File Koala

- `apps/api/src/meetings/meeting-koala.test.ts`
- `apps/koala-pilot/pages/levels.tsx`
- `packages/adapters/src/memory/koala-conversation-memory.test.ts`
- `packages/adapters/src/runtime/context/koala-history-compaction.test.ts`
- `packages/adapters/src/secrets/run-secret-redactions.ts`
- `packages/koala-pilot/migrations/20270130020000_koala_data_levels/migration.sql`
- `packages/koala-pilot/migrations/20270130030000_koala_approvals_and_keys/migration.sql`
- `packages/koala-pilot/migrations/20270130100000_koala_document_level_insider/migration.sql`
- `packages/koala-pilot/src/data-levels.ts`
- `packages/koala-pilot/src/deliveries.ts`
- `packages/koala-pilot/src/permissions-routes.ts`

### Agganci nell’originale

- `apps/api/src/app.ts` — Monta route, menu, controlli del runtime e stato dei servizi; rispetta gli interruttori di posta e Bot Access.
- `apps/api/src/bots/agent-import.ts` — Applica la scelta del computer all’importazione e conserva gli errori; controlla i segreti contenuti nei dati importati.
- `apps/api/src/meetings/meeting-routes.ts` — Verifica il livello prima di esportare la trascrizione di una riunione.
- `packages/adapters/src/memory/conversation-memory.ts` — Esclude ospiti e dati Riservati dalla memoria esterna e filtra i segreti dei turni.
- `packages/adapters/src/runs/assembly/run-assembly-history.ts` — Blocca la ricerca automatica nella memoria esterna durante un turno Riservato.
- `packages/adapters/src/runs/assembly/run-assembly-records.ts` — Determina il ruolo interno per strumenti e memoria; filtra le app spente e carica i segreti da oscurare.
- `packages/adapters/src/runs/assembly/run-runtime.ts` — Usa il runtime protetto e circoscrive gli artefatti di pagina e di turno.
- `packages/adapters/src/runs/tools/run-tools-integrations.test.ts` — Verifica il rifiuto della chiamata MCP prima dell’uscita di dati Riservati.
- `packages/adapters/src/runs/tools/run-tools-memory.test.ts` — Verifica l’oscuramento dei segreti nella scrittura in memoria.
- `packages/adapters/src/runs/tools/run-tools-memory.ts` — Oscura i segreti prima di scrivere un appunto con lo strumento del turno.
- `packages/adapters/src/runs/tools/run-tools.ts` — Controlla il livello prima di preparare o invocare uno strumento esterno.
- `packages/adapters/src/runs/wakeups/background-job-handlers.ts` — Passa i servizi per oscurare segreti al lavoro di conservazione della memoria.
- `packages/adapters/src/runtime/context/history-compaction.ts` — Esclude la memoria esterna dal riassunto protetto.
- `packages/db/src/database/row-security.ts` — Applica ai tentativi il contesto RLS previsto per i controlli.

Per chiamate e sintesi, vedi anche Voce e dettatura.

## `ospiti` — Ospiti e membri interni

Un ospite usa la chat assegnata, con strumenti e accesso allo spazio limitati.

**Attivazione.** `KOALA_PILOT=1` e ruolo ospite nello spazio. La chat condivisa passa da un invito alla pratica. Appunti comuni, ticket, calendario, raccolte e modifica degli agenti seguono i controlli del ruolo interno.

**Migrazioni.** `20270130010000_koala_space_permissions`; chat e inviti usano `20270130050000_koala_chat_projects_teams`.

**Prove.** `pnpm exec vitest run apps/api/src/routes/koala-memory-insiders.test.ts packages/koala-pilot/src/guest-tools.test.ts packages/adapters/src/runtime/context/koala-history-compaction.test.ts packages/adapters/src/runs/assembly/koala-run-assembly-records.test.ts packages/adapters/src/memory/koala-conversation-memory.test.ts apps/mobile/components/koala/workspace.test.tsx` e [collaudo PostgreSQL](#collaudo--prove-di-prodotto).

**Decisione.** Wiki `decisioni.md`, 30/11/2026, i tre cerchi di accesso, e 09/12/2026, risposta agli ospiti senza accesso agli appunti dello spazio.

### File Koala

- `apps/api/src/routes/koala-memory-insiders.test.ts`
- `apps/api/src/routes/koala-memory-insiders.ts`
- `apps/mobile/components/koala/access.tsx`
- `packages/adapters/src/memory/koala-conversation-memory.test.ts`
- `packages/adapters/src/runs/assembly/koala-run-assembly-records.test.ts`
- `packages/adapters/src/runtime/context/koala-history-compaction.test.ts`
- `packages/koala-pilot/migrations/20270130010000_koala_space_permissions/migration.sql`
- `packages/koala-pilot/migrations/20270130050000_koala_chat_projects_teams/migration.sql`
- `packages/koala-pilot/src/guest-tools.test.ts`
- `packages/koala-pilot/src/guest-tools.ts`
- `packages/koala-pilot/src/data-levels.ts`
- `packages/koala-pilot/src/permissions-routes.ts`

### Agganci nell’originale

- `apps/api/src/app.ts` — Monta route, menu, controlli del runtime e stato dei servizi; rispetta gli interruttori di posta e Bot Access.
- `apps/api/src/auth/request-session.ts` — Limita l’accesso allo spazio e monta le route autenticate del pilota; protegge l’account Johnny.
- `apps/api/src/routes/bots.ts` — Richiede un membro interno per modificare l’agente altrui o ripristinarne le istruzioni.
- `apps/api/src/routes/context.ts` — Esclude gli ospiti da ticket, calendario e raccolte; filtra i modelli concessi e applica gli interruttori delle app.
- `apps/api/src/routes/memory.ts` — Monta il controllo Koala sulla creazione di appunti e sulle azioni di scrittura delle abilità. La lista della memoria privata restituisce un elenco vuoto agli ospiti.
- `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts` — Calcola una volta gli strumenti disabilitati per gli ospiti e riusa il risultato nella selezione.
- `packages/adapters/src/runs/assembly/run-assembly-records.ts` — Determina il ruolo interno per strumenti e memoria; filtra le app spente e carica i segreti da oscurare.

Le porte degli inviti sono in Pratiche e il passaggio al computer è nella funzione Computer privato o di squadra.

## `modelli-concessi` — Modelli aziendali e consumi

L’azienda concede modelli alle persone e agli agenti e può bloccare le connessioni personali.

**Attivazione.** `KOALA_PILOT=1`, pagina Modelli aziendali, concessioni per persona o agente e impostazione dei modelli personali. Il Gateway opzionale usa `KOALA_GATEWAY_MODELS`, `RAKAZO_LOCAL_MODELS_URL`, `RAKAZO_LOCAL_MODELS_API_KEY` e il catalogo locale del preset. La scelta vale anche per sforzo, riserve e contabilizzazione.

**Migrazioni.** `20270130000000_koala_pilot_model_grants`, `20270130090000_koala_company_models`, `20270130130000_koala_personal_models`.

**Prove.** `pnpm exec vitest run packages/koala-pilot/src/models/turn-choice.test.ts packages/koala-pilot/src/runtime.test.ts packages/core/src/billing/usage-model-labels.test.ts apps/mobile/components/koala/workspace.test.tsx` e [collaudo PostgreSQL](#collaudo--prove-di-prodotto).

**Decisione.** Wiki `decisioni.md`, 02/12/2026, Giro 12. Il collegamento aziendale può essere a consumo o via abbonamento. Il preset applica la configurazione aziendale, e il codice conserva un’impostazione esplicita per i modelli personali.

### File Koala

- `apps/koala-pilot/pages/levels.tsx`
- `apps/mobile/app/(settings)/koala-workspace.tsx`
- `packages/koala-pilot/migrations/20270130000000_koala_pilot_model_grants/migration.sql`
- `packages/koala-pilot/migrations/20270130090000_koala_company_models/migration.sql`
- `packages/koala-pilot/migrations/20270130130000_koala_personal_models/migration.sql`
- `packages/koala-pilot/src/model-grants.ts`
- `packages/koala-pilot/src/models/`

### Agganci nell’originale

- `apps/api/src/bots/bot-model-update.ts` — Rispetta la selezione del modello e dello sforzo nelle impostazioni dell’agente.
- `apps/api/src/routes/content.ts` — Mostra il nome del modello aziendale nei consumi.
- `apps/api/src/routes/context.ts` — Esclude gli ospiti da ticket, calendario e raccolte; filtra i modelli concessi e applica gli interruttori delle app.
- `apps/api/src/threads/thread-image-admission.ts` — Risolve il modello concesso anche quando serve trattare un’immagine.
- `packages/adapter-kit/src/agent-runtime.ts` — Espone al runtime il controllo prima della chiamata al modello.
- `packages/adapters/src/models/model-selection.ts` — Applica concessioni e sforzo quando si cambia modello dell’agente.
- `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts` — Delega la risoluzione del modello aziendale e ne applica il risultato alla scelta del turno.
- `packages/adapters/src/runs/assembly/run-model-fallbacks.ts` — Registra la riserva aziendale nel percorso condiviso di ripiego.
- `packages/adapters/src/runtime/pi/models/pi-local-provider.ts` — Controlla concessione e destinazione prima di inviare al Gateway.
- `packages/adapters/src/runtime/pi/pi-runtime.ts` — Passa il modello effettivo al controllo comune del runtime Pi.
- `packages/adapters/src/runtime/pi/usage/pi-usage.ts` — Esegue il controllo prima di trasmettere il contesto e contabilizzare il consumo.
- `packages/contracts/src/billing/usage.ts` — Espone l’etichetta aziendale nei consumi.
- `packages/core/src/billing/usage-model-labels.test.ts` — Verifica l’etichetta aziendale dei consumi.
- `packages/core/src/billing/usage-model-labels.ts` — Usa il nome del modello aziendale nei riepiloghi.

## `computer-privato` — Computer privato o di squadra

Chi gestisce l’azienda o lo spazio sceglie il computer iniziale dei nuovi agenti, con una conferma quando cambia il tipo su un agente esistente.

**Attivazione.** Pannelli Computer e Spazio, dove sono abilitate le impostazioni Computer. Il valore di spazio precede quello aziendale, poi vale `COMPUTER_DEFAULT_MODE` (predefinito `team`). Gli ospiti ereditano il valore predefinito nelle creazioni implicite. La quota dei computer privati vale anche per gli agenti figli; l’importazione di un account ripiega sul computer di squadra quando la quota è esaurita.

**Migrazione.** `20270130180000_koala_bot_computer_defaults` nel pacchetto pilota. La tabella Koala conserva le preferenze di azienda e spazio.

**Prove.** `pnpm exec vitest run apps/api/src/client-error-mapping.test.ts apps/mobile/lib/computers/computers-settings.test.tsx apps/mobile/lib/spaces/space-settings.test.tsx apps/web/src/pages/shell/bots/bot-panel.test.tsx packages/adapters/src/bots/child-bots.test.ts packages/db/src/computers/computers.test.ts`. Su un database di prova migrato, con `DATABASE_URL` locale, `VERIFY_DATABASE=1 pnpm exec vitest run apps/api/src/account/account-import.postgres.test.ts packages/db/src/computers/koala-computer-defaults.postgres.test.ts`.

**Decisione.** Scelta del computer privato del 10/12/2026. Per i confini di accesso, vedi wiki `decisioni.md`, 30/11/2026, i tre cerchi.

### File Koala

- `apps/api/src/account/koala-account-import-computer.ts`
- `apps/api/src/computers/koala-computer-default-routes.ts`
- `apps/mobile/components/computers/koala-computer-defaults.tsx`
- `apps/web/src/components/computers/KoalaComputerDefaults.tsx`
- `apps/web/src/pages/shell/bots/koala-computer-mode-switch.tsx`
- `packages/contracts/src/computers/koala-computer-defaults.ts`
- `packages/db/src/computers/koala-computer-defaults.postgres.test.ts`
- `packages/db/src/computers/koala-computer-defaults.ts`
- `packages/i18n/src/koala-computer-defaults.ts`
- `packages/koala-pilot/migrations/20270130180000_koala_bot_computer_defaults/migration.sql`

### Agganci nell’originale

- `apps/api/src/account/account-import.postgres.test.ts` — Verifica il ripiego su un computer di squadra quando l’importazione esaurisce la quota privata.
- `apps/api/src/account/account-import.ts` — Usa il ripiego di squadra durante l’importazione di un account.
- `apps/api/src/bots/agent-import.ts` — Applica la scelta del computer all’importazione e conserva gli errori; controlla i segreti contenuti nei dati importati.
- `apps/api/src/client-error-mapping.test.ts` — Verifica la risposta API quando si raggiunge il limite di computer privati.
- `apps/api/src/routes/bots.ts` — Controlla chi può scegliere il computer per un agente. Nell’importazione da client precedenti, applica il valore predefinito agli ospiti.
- `apps/api/src/routes/computer.ts` — Monta le route per leggere e salvare il computer predefinito.
- `apps/mobile/app/(settings)/agent-import.tsx` — Traduce il rifiuto della scelta del computer durante l’importazione mobile.
- `apps/mobile/app/(settings)/computers.tsx` — Monta il selettore predefinito di azienda sul telefono.
- `apps/mobile/app/(settings)/space.tsx` — Monta il selettore predefinito di spazio sul telefono.
- `apps/mobile/app/bot-settings.tsx` — Mostra l’avviso prima di spostare un agente su un altro tipo di computer.
- `apps/mobile/components/computers/computer-mode-picker.tsx` — Collega la conferma al selettore del computer mobile.
- `apps/mobile/lib/api/roster-signals.ts` — Sottoscrive il segnale di cambio della scelta predefinita sul telefono.
- `apps/mobile/lib/computers/computers-settings.test.tsx` — Aggiorna la prova del menu computer alla nuova lettura delle preferenze.
- `apps/mobile/lib/spaces/organizations.ts` — Rilegge le preferenze aziendali dopo il segnale sul telefono.
- `apps/mobile/lib/spaces/space-settings.test.tsx` — Verifica il pannello della scelta predefinita di spazio sul telefono.
- `apps/web/src/lib/query/space-changes.ts` — Evita la rilettura generica di Johnny e dello spazio; rilegge le preferenze computer al loro segnale.
- `apps/web/src/lib/spaces/organizations.ts` — Rilegge le preferenze aziendali dopo il segnale sul web.
- `apps/web/src/pages/settings/SettingsOverlay.tsx` — Passa Novità agli aggiornamenti e monta il selettore del computer aziendale.
- `apps/web/src/pages/settings/SpaceSettingsPanel.test.tsx` — Fornisce la lettura delle preferenze nella prova del pannello spazio.
- `apps/web/src/pages/settings/SpaceSettingsPanel.tsx` — Monta il selettore predefinito nel pannello spazio web.
- `apps/web/src/pages/shell/bots/agent-import.tsx` — Conserva i valori predefiniti durante la modifica della bozza di importazione.
- `apps/web/src/pages/shell/bots/bot-export-picker.tsx` — Mostra l’errore localizzato quando l’importazione non può scegliere il computer.
- `apps/web/src/pages/shell/bots/bot-panel.test.tsx` — Verifica l’avviso nel pannello agente web.
- `apps/web/src/pages/shell/bots/bot-panel.tsx` — Usa il selettore Koala per il passaggio tra computer privato e di squadra.
- `packages/adapters/src/bots/child-bots.test.ts` — Aggiorna la prova di creazione di un agente figlio per la preferenza predefinita.
- `packages/adapters/src/bots/child-bots.ts` — Risolve il computer dell’agente figlio con le preferenze Koala.
- `packages/adapters/src/computers/bot-computer-switch.ts` — Applica i controlli quando un agente cambia tipo di computer.
- `packages/contracts/src/computers/computers-rpc.ts` — Dichiara i metodi RPC per le preferenze aziendali e di spazio.
- `packages/contracts/src/index.ts` — Esporta il contratto condiviso delle preferenze.
- `packages/contracts/src/spaces/space.ts` — Dichiara i segnali senza contenuto per pannelli, Johnny e preferenze computer.
- `packages/db/src/bots/bot-repository.ts` — Risolve e verifica il computer predefinito quando viene creato l’agente.
- `packages/db/src/computers/computers.test.ts` — Verifica il conteggio a livello di azienda e l’uso della quota.
- `packages/db/src/computers/computers.ts` — Espone il controllo di accesso e i limiti dei computer personali.
- `packages/db/src/index.ts` — Esporta dal database le operazioni sulle preferenze computer.
- `packages/i18n/src/user-error.ts` — Localizza i rifiuti comuni relativi alla scelta del computer.

## `chiavi-programmi` — Chiavi per altri programmi

Chi ha il permesso crea e revoca una chiave per un solo agente, con scadenza facoltativa e diritti di lettura o di lavoro.

**Attivazione.** `KOALA_PILOT=1` monta le route Koala. La pagina Livelli e approvazioni permette di decidere chi crea chiavi; serve una conferma recente dell’identità. Le chiavi di sola lettura rifiutano l’avvio di lavori. L’interruttore `BOT_ACCESS_ENABLED` riguarda il servizio Bot Access dell’originale.

**Migrazioni.** `20270130030000_koala_approvals_and_keys` e `20270130040000_koala_program_key_revocation`.

**Prove.** [Collaudo PostgreSQL](#collaudo--prove-di-prodotto), suite pilota per scadenze, revoche e permessi.

**Decisione.** Wiki `decisioni.md`, 02/12/2026, Giro 12 e avvisi. Limite per agente, scadenza a scelta e traccia dei tentativi nel Registro.

### File Koala

- `apps/koala-pilot/pages/levels.tsx`
- `packages/koala-pilot/migrations/20270130030000_koala_approvals_and_keys/migration.sql`
- `packages/koala-pilot/migrations/20270130040000_koala_program_key_revocation/migration.sql`
- `packages/koala-pilot/src/permissions-routes.ts`
- `packages/koala-pilot/src/program-keys.ts`

### Agganci nell’originale

La registrazione delle route è condivisa con Installazione e servizi, in `apps/api/src/auth/request-session.ts`.

## `pratiche` — Pratiche e inviti

Un membro apre la conversazione di un progetto e invita un consulente alle sole chat e fonti consentite.

**Attivazione.** `KOALA_PILOT=1`, pagina Pratiche nello spazio. Un invito revocato chiude l’accesso e un documento Riservato resta fuori dalla pratica.

**Migrazioni.** `20270130050000_koala_chat_projects_teams` e `20270130150000_koala_workspace_collections`.

**Prove.** `pnpm exec vitest run apps/web/src/lib/auth/sign-in-next.test.ts apps/web/src/App.test.tsx apps/web/src/pages/onboarding/Onboarding.test.tsx apps/web/src/pages/koala-workspace.test.tsx apps/mobile/components/koala/workspace.test.tsx` e [collaudo PostgreSQL](#collaudo--prove-di-prodotto).

**Decisione.** Wiki `aggiornamenti-rakazo.md`, «Che cosa di Koala non si perde in un’unione», e `decisioni.md`, 30/11/2026 sui confini di accesso.

### File Koala

- `apps/koala-pilot/pages/rooms.tsx`
- `apps/mobile/components/koala/access.tsx`
- `apps/mobile/components/koala/practices.tsx`
- `packages/koala-pilot/migrations/20270130050000_koala_chat_projects_teams/migration.sql`
- `packages/koala-pilot/migrations/20270130150000_koala_workspace_collections/migration.sql`
- `packages/koala-pilot/src/chat/`

### Agganci nell’originale

- `apps/web/src/App.test.tsx` — Verifica che il link di invito sopravviva all’accesso.
- `apps/web/src/App.tsx` — Conserva il percorso di invito nell’accesso; monta anche le preferenze d’aspetto.
- `apps/web/src/lib/auth/sign-in-next.test.ts` — Verifica destinazioni di invito valide e rifiuta quelle malformate.
- `apps/web/src/lib/auth/sign-in-next.ts` — Riconosce la destinazione interna dell’invito e ne valida il percorso.
- `apps/web/src/pages/onboarding/Onboarding.test.tsx` — Verifica che il primo ingresso mantenga la destinazione dell’invito.
- `apps/web/src/pages/onboarding/Onboarding.tsx` — Conserva la destinazione passando da accesso a creazione o scelta dello spazio.

Apertura dei pannelli sceglie il pannello Pratiche e lo spazio richiesto. Ospiti limita gli strumenti della chat.

## `progetti` — Progetti e documenti

Un membro organizza i documenti in un progetto e può collegare una pratica a quel progetto.

**Attivazione.** `KOALA_PILOT=1`, pagina Progetti e permessi dello spazio.

**Migrazioni.** `20270130050000_koala_chat_projects_teams` e `20270130150000_koala_workspace_collections`.

**Prove.** `pnpm exec vitest run apps/mobile/components/koala/workspace.test.tsx` e [collaudo PostgreSQL](#collaudo--prove-di-prodotto).

**Decisione.** Wiki `aggiornamenti-rakazo.md`, «Che cosa di Koala non si perde in un’unione», gruppo chat, progetti e squadre.

### File Koala

- `apps/koala-pilot/pages/rooms.tsx`
- `apps/mobile/components/koala/projects.tsx`
- `packages/koala-pilot/migrations/20270130050000_koala_chat_projects_teams/migration.sql`
- `packages/koala-pilot/migrations/20270130150000_koala_workspace_collections/migration.sql`
- `packages/koala-pilot/src/chat/projects-routes.ts`

### Agganci nell’originale

Gli agganci sono condivisi con Apertura dei pannelli, in `apps/web/src/pages/NavLinkPage.tsx` e nello stack delle impostazioni mobile.

## `squadre` — Squadre e ruoli

Chi gestisce lo spazio assegna un coordinatore e ruoli agli agenti di una squadra e apre più conversazioni per quella squadra.

**Attivazione.** `KOALA_PILOT=1`, pagina Squadre e permessi dello spazio.

**Migrazione.** `20270130050000_koala_chat_projects_teams`.

**Prove.** `pnpm exec vitest run apps/mobile/components/koala/workspace.test.tsx packages/adapters/src/runs/assembly/koala-run-assembly-records.test.ts` e [collaudo PostgreSQL](#collaudo--prove-di-prodotto).

**Decisione.** Wiki `aggiornamenti-rakazo.md`, «Che cosa di Koala non si perde in un’unione», e `decisioni.md`, 02/12/2026 sul coordinatore e l’importazione di competenze.

### File Koala

- `apps/koala-pilot/pages/rooms.tsx`
- `apps/mobile/app/(settings)/koala-workspace.tsx`
- `apps/mobile/components/koala/practices.tsx`
- `packages/koala-pilot/migrations/20270130050000_koala_chat_projects_teams/migration.sql`
- `packages/koala-pilot/src/chat/chat-routes.ts`
- `packages/koala-pilot/src/chat/rooms.ts`

### Agganci nell’originale

Apertura dei pannelli monta le pagine. Ospiti controlla gli strumenti nel turno della squadra.

## `guida-aggiornamenti` — Guida e Novità

Chi usa Koala apre la Guida e legge le Novità pubblicate dall’installazione, che può leggere anche l’agente.

**Attivazione.** `KOALA_PILOT=1` espone le voci di menu. `KOALA_NEWS_FILE` fornisce le novità e abilita lo strumento `read_news`. I ticket appartengono all’originale, vengono tradotti e sono limitati agli interni dagli agganci di Ospiti.

**Migrazioni.** Nessuna.

**Prove.** `pnpm exec vitest run packages/koala-brand/src/guide.test.ts packages/koala-pilot/src/news.test.ts apps/web/src/pages/shell/sidebar/sidebar-footer.test.tsx`.

**Decisione.** Wiki `aggiornamenti-rakazo.md`, «Che cosa di Koala non si perde in un’unione», gruppo Base e aspetto.

### File Koala

- `apps/koala-pilot/pages.tsx`
- `apps/mobile/app/(settings)/koala-info.tsx`
- `packages/koala-brand/src/guide.test.ts`
- `packages/koala-brand/src/guide.ts`
- `packages/koala-pilot/src/news.test.ts`
- `packages/koala-pilot/src/news.tool-definition.ts`
- `packages/koala-pilot/src/news.ts`

### Agganci nell’originale

- `apps/mobile/app/(settings)/account.tsx` — Mostra Guida, Novità e collegamenti del pilota; evita la voce degli appunti quando c’è Memoria.
- `apps/web/src/components/DesktopUpdates.tsx` — Sostituisce il collegamento al changelog con Novità nelle impostazioni aggiornamenti.
- `apps/web/src/components/computers/ComputersUnavailableHint.tsx` — Apre la Guida dall’avviso sul computer indisponibile.
- `apps/web/src/pages/settings/SettingsOverlay.tsx` — Passa Novità agli aggiornamenti e monta il selettore del computer aziendale.
- `apps/web/src/pages/shell/shell-overlays.tsx` — Passa al pannello aggiornamenti la disponibilità delle Novità.
- `apps/web/src/pages/shell/sidebar/sidebar-footer.test.tsx` — Verifica la sostituzione del changelog con Novità nel menu e nelle impostazioni.
- `apps/web/src/pages/shell/sidebar/sidebar-footer.tsx` — Indirizza alla Guida e presenta Novità nel menu al posto del changelog.

## `marchio` — Marchio e aspetto

Chi usa Koala vede il proprio marchio e può salvare tema e aspetto dell’agente nelle preferenze personali.

**Attivazione.** `KOALA_PILOT=1` nel renderer web ed Electron, `EXPO_PUBLIC_KOALA_PILOT=1` nel telefono, con il tema del preset in `RAKAZO_THEME`.

**Migrazione.** `20270130120000_koala_appearance`.

**Prove.** `pnpm exec vitest run packages/koala-brand/src/auth-copy.test.ts apps/web/src/pages/auth/koala-auth-preset.test.ts apps/mobile/components/koala/workspace.test.tsx`.

**Decisione.** Wiki `decisioni.md`, 02/12/2026 sul nome Koala Team e 09–10/12/2026 sul rinvio di nome e aspetto definitivi.

### File Koala

- `apps/koala-pilot/assets/`
- `apps/koala-pilot/brand-mark.ts`
- `apps/koala-pilot/theme.json`
- `apps/mobile/components/bots/koala-avatar.tsx`
- `apps/mobile/components/koala/appearance.tsx`
- `apps/mobile/components/koala/preferences.tsx`
- `apps/web/src/lib/preferences/koala-preferences.tsx`
- `apps/web/src/pages/auth/koala-auth-preset.test.ts`
- `packages/koala-brand/`
- `packages/koala-pilot/migrations/20270130120000_koala_appearance/migration.sql`
- `packages/koala-pilot/src/appearance-routes.ts`

### Agganci nell’originale

- `apps/desktop/src/setup-renderer/setup.js` — Usa il nome dell’app dal preset nelle frasi di configurazione.
- `apps/mobile/app/(settings)/general.tsx` — Usa il pannello Aspetto del pilota in luogo del controllo generale sul telefono.
- `apps/mobile/app/_layout.tsx` — Monta le preferenze di aspetto nel layout mobile.
- `apps/mobile/app/sign-in.tsx` — Mostra i testi Koala all’accesso e rispetta l’iscrizione chiusa.
- `apps/mobile/components/bots/bot-avatar.tsx` — Usa l’avatar Koala per gli agenti sul telefono.
- `apps/mobile/components/ui/app-mark.tsx` — Usa il marchio Koala nelle schermate mobili.
- `apps/web/src/App.tsx` — Conserva il percorso di invito nell’accesso; monta anche le preferenze d’aspetto.
- `apps/web/src/main.tsx` — Applica nome, favicon e variante del renderer Koala al bootstrap web.
- `apps/web/src/pages/auth/Auth.tsx` — Mostra Koala Team nel modulo d’accesso web ed Electron.
- `apps/web/src/pages/settings/AppearancePicker.tsx` — Collega il selettore generale del tema alle preferenze Koala.
- `packages/ui-web/src/bot-avatar.tsx` — Rende l’avatar Koala nel renderer condiviso, con stato dell’agente e movimento ridotto.
- `packages/ui-web/src/logo-avatar.tsx` — Rende il logo Koala nelle superfici che usano il logo condiviso.

## `memoria` — Appunti e memoria

I membri interni usano gli appunti di base degli agenti, con i titoli italiani e i limiti di accesso dello spazio.

**Attivazione.** Gli appunti di base si aprono dalle impostazioni dell’agente. La pagina Memoria e le sue route sono predisposte per fogli, ricerca e scrittura protetta. In questo commit `pilotKoalaMemoryEnabled()` restituisce sempre `false`: nessuna variabile attiva Arkbrain o il pannello. I turni Riservati passano dai controlli di Livelli.

**Migrazioni.** `20270130060000_koala_memory`, `20270130160000_koala_base_memory` e `20270130170000_koala_erasure_receipt_space_name`.

**Prove.** `pnpm exec vitest run packages/db/src/spaces/space-memory-copy.test.ts packages/koala-pilot/src/runtime.test.ts apps/web/src/pages/settings/memory-document-label.test.ts apps/mobile/components/koala/workspace.test.tsx`. Il [collaudo PostgreSQL](#collaudo--prove-di-prodotto) verifica memoria di base, filtri per ospiti e cancellazione in uscita.

**Decisione.** Wiki `decisioni.md`, 09/12/2026, «Memoria di Koala Team: base come l’originale, Arkbrain come memoria esterna». L’integrazione Arkbrain per azienda attende i passi successivi.

### File Koala

- `apps/koala-pilot/memory-host.tsx`
- `apps/koala-pilot/memory-page.tsx`
- `apps/mobile/components/koala/memory.tsx`
- `apps/web/src/pages/settings/memory-document-label.test.ts`
- `packages/db/src/spaces/space-memory-copy.test.ts`
- `packages/db/src/spaces/space-memory-copy.ts`
- `packages/koala-pilot/migrations/20270130060000_koala_memory/migration.sql`
- `packages/koala-pilot/migrations/20270130160000_koala_base_memory/migration.sql`
- `packages/koala-pilot/migrations/20270130170000_koala_erasure_receipt_space_name/migration.sql`
- `packages/koala-pilot/src/memory/`

### Agganci nell’originale

- `apps/api/src/cli/space-transfer/space-transfer.postgres.test.ts` — Aggiorna la prova di trasferimento con il titolo iniziale italiano.
- `apps/mobile/app/(settings)/account.tsx` — Mostra Guida, Novità e collegamenti del pilota; evita la voce degli appunti quando c’è Memoria.
- `apps/web/src/pages/settings/SharedNotesSettings.tsx` — Distingue Archivio dagli agenti archiviati e traduce i titoli degli appunti.
- `apps/web/src/pages/space/KnowledgeSection.tsx` — Traduce Archivio e agenti archiviati come voci distinte.
- `packages/db/src/account/bootstrap-user.ts` — Inizializza gli appunti del nuovo account con il testo italiano.
- `packages/db/src/spaces/spaces.ts` — Inizializza gli appunti dello spazio con il testo italiano.

I limiti per ospiti e dati Riservati sono negli agganci di Ospiti e Livelli.

## `voce-locale` — Voce e dettatura

Chi usa microfono, chiamate o lettura ad alta voce mantiene il riconoscimento sul dispositivo nelle chat Riservate o di livello ignoto.

**Attivazione.** `KOALA_PILOT=1` nelle API e nel renderer, `EXPO_PUBLIC_KOALA_PILOT=1` sul telefono. Le impostazioni Voce e `PHONE_CALLS_ENABLED` governano servizi e telefonate. Serve una lingua supportata sul dispositivo per dettare in un filo protetto. Se manca, resta la scrittura. Il browser può leggere quando il server non ha una voce pronta.

**Migrazione.** `20270130140000_koala_thread_voice_candidates`.

**Prove.** `pnpm exec vitest run apps/api/src/calls/voice-koala.test.ts apps/desktop/src/main/system/system-speech-koala.test.ts apps/desktop/src/preload/preload-koala.test.ts apps/web/src/lib/calls/dictation-koala.test.ts apps/web/src/lib/calls/call-session-koala.test.ts apps/web/src/pages/shell/chat/use-read-aloud-koala.test.tsx apps/mobile/lib/calls/local-call-koala.test.ts apps/mobile/lib/calls/call-session-koala.test.ts apps/mobile/lib/calls/incoming-calls-koala.test.ts apps/mobile/lib/composer/composer-dictation-koala.test.tsx apps/mobile/lib/thread/thread-voice-koala.test.tsx apps/mobile/lib/voice/dictation-koala.test.ts apps/mobile/lib/voice/voice-koala.test.ts packages/koala-pilot/src/thread-voice.test.ts`.

**Decisione.** Wiki `decisioni.md`, entrambe le voci Voce dell’08/12/2026. Dettatura locale nelle chat Riservate, voce del browser disponibile e voce del telefono mantenuta.

### File Koala

- `apps/api/src/calls/voice-koala.test.ts`
- `apps/desktop/src/main/system/system-speech-koala.test.ts`
- `apps/desktop/src/preload/preload-koala.test.ts`
- `apps/mobile/lib/calls/call-session-koala.test.ts`
- `apps/mobile/lib/calls/incoming-calls-koala.test.ts`
- `apps/mobile/lib/calls/local-call-koala.test.ts`
- `apps/mobile/lib/calls/local-call-koala.ts`
- `apps/mobile/lib/composer/composer-dictation-koala.test.tsx`
- `apps/mobile/lib/thread/thread-voice-koala.test.tsx`
- `apps/mobile/lib/voice/dictation-koala.test.ts`
- `apps/mobile/lib/voice/on-device-language.ts`
- `apps/mobile/lib/voice/voice-koala.test.ts`
- `apps/web/src/lib/calls/call-session-koala.test.ts`
- `apps/web/src/lib/calls/dictation-koala.test.ts`
- `apps/web/src/pages/shell/chat/use-browser-read-aloud.ts`
- `apps/web/src/pages/shell/chat/use-read-aloud-koala.test.tsx`
- `packages/koala-brand/src/voice.ts`
- `packages/koala-pilot/migrations/20270130140000_koala_thread_voice_candidates/migration.sql`
- `packages/koala-pilot/src/thread-voice.test.ts`
- `patches/expo-speech-recognition@58.0.1.patch`

### Agganci nell’originale

- `apps/api/src/calls/speech-summary.ts` — Controlla il filo prima di riassumere un testo per la lettura.
- `apps/api/src/calls/voice.ts` — Vincola sintesi e trascrizione al filo, gestisce l’anteprima e distingue i flussi delle riunioni.
- `apps/api/src/meetings/media/meeting-media.ts` — Distingue la sessione audio firmata della riunione dalla voce di un filo.
- `apps/api/src/messaging/intake/direct-intake.ts` — Propaga il filo alla trascrizione dei messaggi diretti.
- `apps/api/src/messaging/messaging-inbound.test.ts` — Adatta la prova dei messaggi in ingresso al passaggio del filo.
- `apps/api/src/messaging/messaging-inbound.ts` — Dichiara il filo nel contratto di trascrizione dei messaggi.
- `apps/api/src/messaging/messaging-runtime.ts` — Passa il filo dal runtime della messaggistica al servizio vocale.
- `apps/api/src/phone-calls/phone-call-voice.ts` — Controlla il filo prima di aprire la voce della telefonata.
- `apps/api/src/threads/thread-snapshot.ts` — Inserisce nel filo l’indicazione che richiede la voce locale.
- `apps/desktop/native/speech/main.swift` — Richiede al riconoscitore Swift una lingua utilizzabile sul Mac senza rete.
- `apps/desktop/src/main/ipc/ipc-channels.ts` — Dichiara il canale IPC per l’ascolto sul dispositivo.
- `apps/desktop/src/main/main.ts` — Legge gli interruttori di aggiornamento e stack locale; collega anche l’IPC per la voce locale.
- `apps/desktop/src/main/system/system-speech.ts` — Passa il requisito solo locale al processo nativo del Mac.
- `apps/desktop/src/preload/preload.cjs` — Espone nel preload il comando IPC di riconoscimento locale.
- `apps/mobile/components/composer/thread-composer.tsx` — Passa il filo al microfono del compositore mobile.
- `apps/mobile/components/thread/thread-screen.tsx` — Mostra l’esito di Johnny nella conversazione; passa il filo ai controlli vocali.
- `apps/mobile/lib/calls/call-deps.ts` — Prepara trascrizione e lettura della chiamata col vincolo del filo.
- `apps/mobile/lib/calls/call-session.ts` — Applica il requisito locale e comunica quando il microfono della chiamata è indisponibile.
- `apps/mobile/lib/calls/incoming-calls.ts` — Carica il filo per la chiamata ricevuta dalla schermata di sistema.
- `apps/mobile/lib/calls/voice-call-entry.ts` — Propaga al piano di chiamata il requisito del filo dichiarato dal server.
- `apps/mobile/lib/composer/composer-dictation.ts` — Verifica il livello del filo prima di avviare la dettatura mobile.
- `apps/mobile/lib/thread/thread-voice.ts` — Vincola lettura e chiamata mobile al filo, anche quando deve ancora essere caricato.
- `apps/mobile/lib/voice/dictation.ts` — Verifica il riconoscimento sul telefono per la lingua e lo impone a ogni ripresa.
- `apps/mobile/lib/voice/voice-clip.ts` — Passa il filo alla trascrizione delle clip.
- `apps/mobile/lib/voice/voice.ts` — Passa filo e lingua dell’interfaccia alla preparazione e resa vocale mobile.
- `apps/web/src/lib/calls/call-session.test.ts` — Verifica il passaggio del filo alle risposte della chiamata.
- `apps/web/src/lib/calls/call-session.ts` — Blocca il microfono remoto nelle chiamate vincolate al riconoscimento locale.
- `apps/web/src/lib/calls/desktop-speech.ts` — Usa l’IPC locale di Electron nel riconoscitore web quando serve.
- `apps/web/src/lib/calls/dictation.ts` — Verifica il filo e il supporto locale prima di dettare su web o desktop.
- `apps/web/src/lib/calls/tts.ts` — Passa filo e lingua alle richieste di preparazione e lettura su web.
- `apps/web/src/pages/Shell.tsx` — Collega la lettura del browser e il filo alla chat; passa anche menu e spazio ai pannelli.
- `apps/web/src/pages/shell/chat/use-read-aloud.ts` — Collega lettura del browser e vincolo locale al comando di lettura.
- `apps/web/src/pages/shell/composer/chat-composer-area.tsx` — Mostra stato e seguito del caso; verifica il livello del filo prima della dettatura.
- `apps/web/src/pages/shell/composer/composer.tsx` — Passa riferimento e verifica del filo al microfono nel compositore.
- `apps/web/src/pages/shell/composer/hold-to-talk.tsx` — Fissa il filo e applica il vincolo locale al comando tieni-per-parlare.
- `packages/adapters/src/phone-calls/phone-call-bridge.ts` — Propaga il filo della telefonata alla nuova sessione vocale.
- `packages/contracts/src/clients/desktop.ts` — Dichiara il metodo facoltativo di dettatura sul dispositivo in Electron.
- `packages/contracts/src/models/models-rpc.ts` — Dichiara filo, lingua e requisito locale nel contratto voce.
- `packages/contracts/src/threads/thread.ts` — Dichiara il campo che impone voce locale nella fotografia del filo.
- `packages/core/src/calls/call-thread-guard.ts` — Espone il filo fissato dalla chiamata ai client.
- `pnpm-workspace.yaml` — Applica la correzione Expo che impedisce il riconoscimento iOS remoto quando è richiesto quello locale.

## `johnny` — Johnny e Officina

Chi menziona Johnny può segnalare un problema, ricevere una conferma e seguirlo in Officina.

**Attivazione.** `KOALA_PILOT=1`, `KOALA_JOHNNY_ENABLED=true`, `KOALA_JOHNNY_REVIEWER_USER_ID` e ponte della regia per lo stato di consegna. L’interruttore lascia Officina nascosta quando Johnny è spento.

**Migrazioni.** `20270130070000_koala_johnny`, `20270130080000_koala_johnny_bridge`, `20270130110000_koala_johnny_room_status`.

**Prove.** `pnpm exec vitest run packages/koala-pilot/src/johnny/protocol.test.ts` e suite Johnny nel [collaudo PostgreSQL](#collaudo--prove-di-prodotto).

**Decisione.** Wiki `aggiornamenti-rakazo.md`, «Che cosa di Koala non si perde in un’unione», gruppo Johnny e Officina. Chi apre un caso usa dati adatti alla revisione.

### File Koala

- `apps/koala-pilot/johnny-client.ts`
- `apps/koala-pilot/johnny-status.tsx`
- `apps/koala-pilot/officina-link.tsx`
- `apps/koala-pilot/officina.tsx`
- `apps/web/src/pages/shell/chat/watch-johnny.ts`
- `packages/koala-pilot/johnny-bridge/`
- `packages/koala-pilot/migrations/20270130070000_koala_johnny/migration.sql`
- `packages/koala-pilot/migrations/20270130080000_koala_johnny_bridge/migration.sql`
- `packages/koala-pilot/migrations/20270130110000_koala_johnny_room_status/migration.sql`
- `packages/koala-pilot/src/johnny/`

### Agganci nell’originale

- `apps/api/src/auth/request-session.ts` — Limita l’accesso allo spazio e monta le route autenticate del pilota; protegge l’account Johnny.
- `apps/api/src/threads/thread-send.ts` — Riconosce la menzione e salva la richiesta o la ricevuta senza turno di modello quando previsto.
- `apps/api/src/threads/thread-target.ts` — Registra e recupera le ricevute dei messaggi diretti a una persona.
- `apps/mobile/components/thread/thread-screen.tsx` — Mostra l’esito di Johnny nella conversazione; passa il filo ai controlli vocali.
- `apps/web/src/pages/Shell.tsx` — Collega la lettura del browser e il filo alla chat; passa anche menu e spazio ai pannelli.
- `apps/web/src/pages/shell/composer/chat-composer-area.tsx` — Mostra stato e seguito del caso; verifica il livello del filo prima della dettatura.
- `apps/web/src/pages/shell/composer/use-composer-actions.ts` — Aggiorna il turno solo quando il messaggio ha avviato un lavoro.
- `apps/web/src/pages/shell/sidebar/shell-sidebar.tsx` — Collega le pagine interne al menu anche in Electron e mostra Officina quando disponibile.
- `packages/contracts/src/threads/thread-send.ts` — Dichiara la ricevuta di invio senza un turno agente.

## `distribuzione` — Pacchetti per telefono e computer

Chi installa Koala riceve pacchetti con icone, permessi, aggiornamenti e indirizzi della propria distribuzione.

**Attivazione.** `EXPO_PUBLIC_KOALA_PILOT=1` per Expo, `KOALA_PILOT=1` per Electron e web. `EXPO_PUBLIC_KOALA_UPDATE_URL` e `EXPO_PUBLIC_KOALA_SUPPORT_URL` impostano aggiornamenti e assistenza. Electron usa `KOALA_DESKTOP_UPDATE_URL`, `KOALA_DESKTOP_STACK_DIR`, `RAKAZO_COMPUTER_IMAGE` e, per lo stack nativo, `RAKAZO_SERVER_BUNDLE`. Il preset spegne aggiornamenti o stack locale se manca la relativa configurazione.

**Migrazioni.** Nessuna.

**Prove.** `KOALA_PILOT=1 pnpm --filter @rakazo/desktop build` e `KOALA_PILOT=1 pnpm --filter @rakazo/web build`. Per build mobile e scansione dei pacchetti, vedi [Telefoni](../koala-nuovo/telefoni.md).

**Decisione.** Wiki `decisioni.md`, 08/12/2026, pilota e account Apple, e 09/12/2026 sul sì separato per l’installazione.

### File Koala

- `apps/koala-pilot/assets/it.lproj/InfoPlist.strings`
- `apps/koala-pilot/check-desktop-package.mjs`
- `apps/koala-pilot/check-mobile-package.py`
- `apps/koala-pilot/electron-builder.mjs`
- `apps/koala-pilot/mobile-brand-transformer.cjs`
- `packages/koala-brand/assets/`

### Agganci nell’originale

- `apps/desktop/scripts/build.mjs` — Applica il preset Electron e le sostituzioni di marchio, indirizzi e risorse.
- `apps/desktop/src/main/main.ts` — Legge gli interruttori di aggiornamento e stack locale; collega anche l’IPC per la voce locale.
- `apps/desktop/src/main/this-computer/local-stack.ts` — Gestisce lo stack desktop quando le immagini locali sono disabilitate.
- `apps/mobile/app.config.ts` — Configura nome, icone, permessi, identificativo e risorse Expo.
- `apps/mobile/lib/api/client-update.ts` — Usa il canale di distribuzione Koala per l’aggiornamento obbligatorio.
- `apps/mobile/lib/billing/self-hosted-support.ts` — Usa il collegamento di assistenza configurato per il pacchetto Koala.
- `apps/mobile/metro.config.js` — Separa la cache Metro, applica il trasformatore del marchio e verifica le destinazioni nel bundle.
- `apps/web/vite.config.ts` — Passa al renderer web il preset del marchio in compilazione.

## `traduzioni` — Italiano

Chi sceglie italiano legge anche errori, permessi vocali, memoria e menu con testi adatti a Koala.

**Attivazione.** Lingua selezionata dall’utente. Il preset web usa `VITE_DEFAULT_UI_LOCALE=it`.

**Migrazioni.** Le stringhe iniziali degli appunti e i messaggi sul computer seguono le rispettive funzioni.

**Prove.** `pnpm exec vitest run apps/web/src/lib/locale/space-policy-locales.test.ts apps/web/src/lib/locale/trial-it-copy.test.ts apps/web/src/pages/settings/memory-document-label.test.ts packages/db/src/spaces/space-memory-copy.test.ts`.

**Decisione.** Wiki `aggiornamenti-rakazo.md`, «Che cosa di Koala non si perde in un’unione», italiano e messaggi d’errore. Gli aggiornamenti ai cataloghi vanno riprovati nelle schermate che usano quelle voci.

### File Koala

- `apps/web/src/lib/locale/space-policy-locales.test.ts`
- `apps/web/src/lib/locale/trial-it-copy.test.ts`
- `packages/db/src/spaces/space-memory-copy.ts`
- `packages/i18n/src/koala-computer-defaults.ts`
- `packages/koala-brand/src/auth-copy.ts`

### Agganci nell’originale

- `apps/desktop/src/main/locales/it.ts` — Traduce l’avviso quando il computer locale è indisponibile.
- `apps/mobile/app/pair.tsx` — Nomina Koala Team nelle istruzioni di abbinamento con il telefono.
- `apps/web/src/pages/shell/bots/bot-settings-sections.tsx` — Distingue la visibilità della chat dalla scelta del computer nella descrizione.
- `packages/testkit/src/lingui-core-macro.ts` — Supporta il contesto Lingui nella macro in prova per distinguere Archivio dalle altre voci.

I cataloghi sono elencati nelle Eccezioni. Il catalogo italiano include anche il nome, il filtro Tutti i ticket, Archivio e i messaggi sul computer. Gli altri cataloghi seguono le chiavi aggiornate da Lingui.

## `pagine` — Apertura dei pannelli

Chi apre un collegamento Koala dal menu o da un invito raggiunge il pannello interno su web, Electron o telefono.

**Attivazione.** `KOALA_PILOT=1` espone i collegamenti dal server, con i permessi e la disponibilità delle singole funzioni. I client rileggono lo spazio dopo un segnale senza contenuto.

**Migrazioni.** Nessuna per l’apertura. Le pagine usano i dati e le migrazioni delle relative funzioni.

**Prove.** `pnpm exec vitest run apps/web/src/App.test.tsx apps/web/src/pages/koala-workspace.test.tsx apps/mobile/components/koala/workspace.test.tsx`.

**Decisione.** Wiki `decisioni.md`, 08/12/2026, Strada A. L’originale ospita l’apertura e le pagine stanno nei file Koala.

### File Koala

- `apps/koala-pilot/nav-links.ts`
- `apps/koala-pilot/package.json`
- `apps/koala-pilot/page-controls.tsx`
- `apps/koala-pilot/page-data.ts`
- `apps/koala-pilot/pages.tsx`
- `apps/mobile/app/(settings)/koala-info.tsx`
- `apps/mobile/app/(settings)/koala-workspace.tsx`
- `apps/mobile/components/koala/api.ts`
- `apps/mobile/components/koala/controls.tsx`
- `packages/koala-pilot/src/workspace-changes.ts`
- `packages/koala-pilot/src/workspace-routes.ts`

### Agganci nell’originale

- `apps/api/src/app.ts` — Monta route, menu, controlli del runtime e stato dei servizi; rispetta gli interruttori di posta e Bot Access.
- `apps/mobile/lib/api/mobile-types.ts` — Espone i collegamenti del pilota nella configurazione usata dalla chat mobile.
- `apps/mobile/lib/settings/settings-sheet.ts` — Registra le schermate Koala nello stack delle impostazioni mobile.
- `apps/web/src/lib/query/space-changes.ts` — Evita la rilettura generica di Johnny e dello spazio; rilegge le preferenze computer al loro segnale.
- `apps/web/src/pages/NavLinkPage.tsx` — Apre le pagine interne della guida e dello spazio su web ed Electron; rilegge dopo le notifiche.
- `apps/web/src/pages/Shell.tsx` — Collega la lettura del browser e il filo alla chat; passa anche menu e spazio ai pannelli.
- `apps/web/src/pages/shell/sidebar/shell-sidebar.tsx` — Collega le pagine interne al menu anche in Electron e mostra Officina quando disponibile.
- `apps/web/src/styles.css` — Include i pannelli Koala nella scansione Tailwind.
- `packages/contracts/src/spaces/space.ts` — Dichiara i segnali senza contenuto per pannelli, Johnny e preferenze computer.

## `collaudo` — Prove di prodotto

Chi prepara un aggiornamento può ripetere localmente i casi su permessi, modelli, pratiche, memoria e Johnny con dati finti.

**Attivazione.** Per le prove integrate servono le dipendenze del progetto e un database PostgreSQL locale di prova, separato da qualsiasi installazione. Impostare `DATABASE_URL` per il login applicativo senza privilegi da superutente e seguire [la preparazione](../koala-nuovo/rapporto-prova.md) per generazione Prisma, migrazioni e permessi.

**Migrazioni.** Le suite usano schema e migrazioni dell’originale più quelle Koala.

**Prove.** `KOALA_PILOT_VERIFY=1 VERIFY_DATABASE=1 pnpm exec vitest run packages/testkit/src/product/koala-pilot.postgres.test.ts packages/testkit/src/product/koala-johnny.postgres.test.ts`.

**Decisione.** Wiki `decisioni.md`, 10/12/2026 sulle prove autonome nel browser e 09/12/2026 sul controllo prima dell’installazione.

### File Koala

- `apps/mobile/components/koala/workspace.test.tsx`
- `apps/web/src/pages/koala-workspace.test.tsx`
- `docs/koala-nuovo/guida-prova.md`
- `docs/koala-nuovo/rapporto-prova.md`
- `packages/testkit/src/product/koala-insieme.ts`
- `packages/testkit/src/product/koala-johnny.postgres.test.ts`
- `packages/testkit/src/product/koala-pilot.postgres.test.ts`

### Agganci nell’originale

## Eccezioni

L’elenco include solo file dell’originale che cambiano. Le immagini del marchio sono file Koala nuovi sotto `packages/koala-brand/assets/` e quindi non richiedono un’eccezione. I cataloghi, i manifest JSON e il lockfile richiedono un controllo del diff quando si unisce una nuova base.

| File                                          | Funzione per il conteggio | Motivo                                                                                                                                           |
| --------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/api/package.json`                       | `installazione`           | JSON senza commenti. Dipendenza del server dal pacchetto pilota.                                                                                 |
| `apps/mobile/package.json`                    | `distribuzione`           | JSON senza commenti. Dipendenza Expo da marchio e risorse Koala.                                                                                 |
| `apps/web/package.json`                       | `installazione`           | JSON senza commenti. Dipendenze web da marchio e pagine Koala.                                                                                   |
| `infra/compose/docker-compose.standalone.yml` | `installazione`           | Generato da `docker-compose.images.yml` e dall’overlay standalone. Il generatore scarta i commenti, quindi i segni restano nel Compose sorgente. |
| `package.json`                                | `mappa`                   | JSON senza commenti. Registra il comando di controllo.                                                                                           |
| `packages/adapters/package.json`              | `installazione`           | JSON senza commenti. Collega gli adattatori ai controlli del pilota.                                                                             |
| `packages/i18n/locales/ar/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/de/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/en/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/es/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/fr/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/he/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/hi/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/id/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/it/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/ja/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/ko/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/nl/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/pl/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/pt-BR/messages.po`     | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/ru/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/th/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/tr/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/uk/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/vi/messages.po`        | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/zh-CN/messages.po`     | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/locales/zh-TW/messages.po`     | `traduzioni`              | Catalogo Lingui gestito per estrazione. I commenti editoriali possono andare persi alla rigenerazione.                                           |
| `packages/i18n/package.json`                  | `computer-privato`        | JSON senza commenti. Esporta il punto di accesso ai messaggi localizzati sul computer.                                                           |
| `packages/testkit/package.json`               | `collaudo`                | JSON senza commenti. Collega il testkit di prodotto al pilota.                                                                                   |
| `packages/ui-web/package.json`                | `marchio`                 | JSON senza commenti. Collega i componenti condivisi web al marchio.                                                                              |
| `pnpm-lock.yaml`                              | `installazione`           | Lockfile rigenerato da pnpm per le dipendenze condivise.                                                                                         |
| `vitest.processes.json`                       | `collaudo`                | JSON senza commenti. Registra le prove di prodotto che avviano processi.                                                                         |
