# Giro 13 — ripresa del 4 dicembre 2026

**L'originale ha pubblicato Exact 0.1.0-alpha.4 per Mac.** La testa esaminata ha un solo catalogo inglese e documenta l'installazione accanto all'app standard. Exact resta fuori dalle costruzioni e dai rilasci di Koala Team. [Pagina della versione di prova](https://github.com/elie222/rakazo/releases/tag/exact-v0.1.0-alpha.4)

**FERMO.** L'importazione di agenti da esportazione tocca la decisione separata sulle chiavi nei testi importati. La fermata è scattata prima dell'unione.

- Giro 12 `a8fd265bbc3dd5fc75f30d2807700c3e29ec5a03`. Il ramo di lavoro partiva da `e59690e6d4af1f0b2a3853fcd7690151ee44ce4b`, che aggiungeva i rapporti del precontrollo.
- Testa ufficiale fissata a `a4cc9965c9c5fb3f504fefa39d0221a1c12abf41`, datata `2026-12-04T13:29:55+02:00`. 545 commit nuovi, di cui 85 dopo il precontrollo della notte. Nessuna testa unita.
- Simulazione sul ramo di lavoro con 283 file in conflitto. Zero risoluzioni applicate.
- Riscontri in `/Users/matteolavoro/orca/artifacts/koala-manager/aggiornamenti-rakazo/2026-12-04b-prove`.

## Decisione coinvolta

La proposta 5 consente l'importazione di un agente da un'esportazione. Il 2 dicembre l'owner ha deciso separatamente che un testo riconosciuto come possibile chiave resta bloccato e la chiave si inserisce a parte. La decisione è in `wiki/decisioni.md`, sezione «Koala Team: regole opposte, chi le sostituisce, chiavi all'importazione, avvisi e credito comune», evento `e1107` dell'elemento 74.

Il commit `1ec41e90499699ebb6be9b273d0f4bc9e5396618` aggiunge al percorso normale il formato di esportazione dell'originale. Le istruzioni e le memorie passano per il rilevatore, che aggiunge `containsKey` senza cambiare il testo (`packages/core/src/agent-import/index.ts:374`). Nel selettore comune le voci rilevate partono deselezionate, ma possono essere riselezionate (`packages/core/src/agent-import/selection.ts:12`, `apps/web/src/pages/shell/bots/agent-import-plan.tsx:65` e `:239`). Sul server la funzione `selected` verifica gli identificativi e lo stato, poi usa le istruzioni selezionate e salva il testo delle memorie scelte (`apps/api/src/bots/agent-import.ts:369`, `:504`, `:628` e `:809`). Il comportamento di deselezione iniziale esisteva per altri formati sul giro 12. Il nuovo formato lo riusa.

Alla ripresa, Koala Team può assegnare l'importazione con il blocco sia nella schermata sia nella scrittura lato server, oppure tenere spento il nuovo percorso di importazione finché il blocco non è pronto. Il punto 5 resta sospeso in questo giro. La decisione del 4 dicembre sull'accesso MCP risolve la fermata della notte.

## Decisioni da applicare alla ripresa

- Accesso MCP con credenziali OAuth del client e chiavi personali entrambi attivi. Conciliare `apps/api/src/bot-access/mcp-route.ts` e `apps/api/src/app.ts` mantenendo i due ingressi. I cinque controlli specifici di Koala rimangono nel lavoro separato deciso dall'owner.
- Ripristinare fornitori con login e a chiave, compresi quelli compatibili con OpenAI secondo i controlli dell'originale. Rendere disponibili Claude Code, OpenCode e Antigravity nel percorso cliente e ripristinare il gettone Claude Code. Mantenere il collegamento dei modelli a cura del titolare o dell'amministratore dell'azienda. Riferimento `2026-12-04-accessi-agenti.md`.
- Mantenere le barriere di accesso per chat, gruppi, routine e connettori, incluse quelle del commercialista. Mantenere la memoria di Koala, le impostazioni del marchio e le regole del fork che l'owner non ha cambiato.

| Voce del 2 dicembre              | Indicazione per la ripresa                                                                                                        |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1 — Exact                        | Conservare la cartella fuori dalle costruzioni e dai rilasci.                                                                     |
| 2 — Pagine come app              | Accendere. Includere il controllo aggiunto sulla versione che concede le capacità.                                                |
| 3 — Routine ed eventi            | Accendere secondo i livelli di accesso ai servizi condivisi.                                                                      |
| 4 — Email lunghe                 | Accendere la lettura per intero.                                                                                                  |
| 5 — Importazione da esportazione | Sospesa per la decisione sulle chiavi nei testi.                                                                                  |
| 6 — Allegati e chat              | Accendere EPUB, riproduzione e miniature video, formule e gallerie.                                                               |
| 7 — Gruppi                       | Accendere con le barriere delle chat Koala.                                                                                       |
| 8 — Approvazioni                 | Accendere schede più chiare e conferma esplicita per riprendere il lavoro.                                                        |
| 9 — Lavoro fra agenti            | Accendere sotto i livelli di accesso.                                                                                             |
| 10 — Menu modelli                | Accendere i modelli dell'azienda.                                                                                                 |
| 11 — Ordine dei fornitori        | Accendere nella configurazione aziendale.                                                                                         |
| 12 — Impostazioni dell'account   | Integrare salvaguardando Aspetto, Memoria e modelli dell'azienda.                                                                 |
| 13 — Memorie esterne             | Escludere Serenity e le altre memorie esterne.                                                                                    |
| 14 — Computer esterni            | Lasciare spenti i nuovi fornitori e i collegamenti a computer personali.                                                          |
| 15 — Integrazione DigitalOcean   | Lasciare spenta.                                                                                                                  |
| 16 — Pausa di uno spazio         | Accendere per il gestore del server.                                                                                              |
| 17 — Tailscale                   | Lasciare spento.                                                                                                                  |
| 18 — App per computer            | Accendere chat non lette, domanda veloce e navigazione. Conservare le regole Koala sulle sorgenti degli aggiornamenti.            |
| 19 — Programmi in ingresso       | Accendere CLI e MCP con login e chiave personale. Escludere la pubblicazione su npm dell'originale.                               |
| 20 — Vietnamita                  | Includere il catalogo e verificarne la parità.                                                                                    |
| 21 — Commerciale                 | Escludere offerte, affiliazione, hosting e collegamenti commerciali dell'originale.                                               |
| 22 — Distribuzione               | Escludere Snap Store, winget e nuovi flussi di rilascio. La prova dell'app Mac in Rust è rinviata dalla decisione del 4 dicembre. |
| 23 — Correzioni                  | Integrare correzioni di sicurezza e funzionamento compatibili con le scelte del fork.                                             |

Tra gli 85 commit successivi al precontrollo ci sono il fissaggio dei messaggi, l'archiviazione dei ticket e gli aggiornamenti brevi sperimentali. Sono funzioni distinte dalle proposte approvate e restano fuori dalle attivazioni di questo giro. Vanno tenuti fuori anche il nuovo comando per attribuire crediti commerciali e i nuovi collegamenti ai siti e agli store dell'originale.

## Servizi esterni, istruzioni e flussi

Restano da tenere spenti i servizi dell'autore e l'aggiornatore verso le sue immagini e repository, i nuovi computer DigitalOcean ed exe.dev, Kubernetes, Boat, i computer personali, l'integrazione DigitalOcean e Tailscale. Restano da escludere Serenity, le altre memorie esterne e la parte commerciale dell'originale. Il precontrollo del passo 1a resta il riferimento per i collegamenti esistenti, l'isolamento dell'aggiornatore e le sorgenti delle immagini.

L'originale aggiunge `publish-cli.yml`, `release-exact.yml` e, dopo il precontrollo, `pr-metadata.yml`. Modifica anche flussi eliminati dal fork. Nessun flusso è stato ripristinato. Le istruzioni per agenti e le skill dell'originale, comprese quelle modificate da `2ba72e370`, sono state trattate come dati.

Il lockfile ufficiale include gli aggiornamenti `ws`, `cross-spawn`, `minimatch`, `engine.io` e `tar` e le patch per `@daytona/sdk` e `node-gyp`. Fra le voci con controllo di build in `pnpm-workspace.yaml`, il confronto delle versioni mostra `@google/genai` da `2.32.0` a `3.6.1`, con build disabilitata. Per `@sentry/cli` ed `electron-winstaller` le versioni già presenti sono le stesse, ma l'originale abilita i loro script. Il fork li lascia disabilitati. La verifica degli script di tutte le dipendenze del lockfile finale resta da fare quando esisterà il candidato.

## Verifiche

| Comando                                                                                               | Codice | Esito                                                                   |
| ----------------------------------------------------------------------------------------------------- | -----: | ----------------------------------------------------------------------- |
| `director.py risorse`                                                                                 |      0 | Semaforo verde.                                                         |
| `git fetch --no-tags rakazo-ufficiale main`                                                           |      0 | Testa ufficiale recuperata.                                             |
| `git rev-parse --verify FETCH_HEAD`                                                                   |      0 | Stesso identificativo della testa ufficiale fissata.                    |
| `git rev-list --count HEAD..rakazo-ufficiale/main`                                                    |      0 | 545 commit nuovi.                                                       |
| `git merge-tree --write-tree --name-only --no-messages HEAD a4cc9965c9c5fb3f504fefa39d0221a1c12abf41` |      1 | 283 file in conflitto. Simulazione senza modifica all'albero di lavoro. |
| `git ls-remote --tags rakazo-ufficiale '*exact*'`                                                     |      0 | Tag `exact-v0.1.0-alpha.4` confermato.                                  |

`biome format --write` sui due rapporti ha dato codice 0 con il binario 2.6.4 già presente sul Mac. La configurazione del ramo dichiara 2.6.6 e il comando segnala la differenza di versione.

La fermata precede l'unione e quindi anche verifica dei tipi, lint completo, Vitest, parità delle lingue, prove degli installatori e confronto su PostgreSQL. Lo script completo comprende un'installazione delle dipendenze, vietata nell'incarico di ripresa. La rilettura indipendente spetta a Koala Team. Nessun contenitore, server o programma di prodotto è stato avviato.

## Migrazioni ufficiali

31 migrazioni aggiunte dall'originale dopo il giro 12, comprese le tre arrivate dopo il precontrollo. Gli effetti e il ritorno sono valutati sul codice SQL. Nessuna migrazione o procedura di ritorno è stata provata.

| Migrazione                                                 | Effetto                                                                              | Ritorno                                                                                                                      |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `20261231230000_ticket_archive`                            | Registra la data di archiviazione dei ticket.                                        | Rimozione della colonna con perdita dello stato di archiviazione.                                                            |
| `20270104120000_page_version_abilities`                    | Registra le capacità per versione di pagina.                                         | Rimozione colonna con perdita dei valori nuovi.                                                                              |
| `20270104130000_page_apps`                                 | Crea le installazioni delle pagine e aggiunge icone.                                 | Rimozione tabella e colonne con perdita di installazioni e icone.                                                            |
| `20270104140000_paired_device_kind`                        | Distingue i dispositivi e aggiorna i trigger delle routine.                          | Ripristino dello schema e dei trigger. Le autorizzazioni azzerate durante l'uso richiedono una copia.                        |
| `20270105120000_usage_records_covering_idx`                | Aggiunge un indice esteso sui consumi.                                               | Rimozione indice.                                                                                                            |
| `20270105120001_drop_usage_records_space_user_created_idx` | Rimuove l'indice dei consumi sostituito.                                             | Ricreazione indice.                                                                                                          |
| `20270105140000_lease_change_signals`                      | Aggiunge segnali per cambi di assegnazione dei lavori e computer.                    | Rimozione dei trigger e ripristino delle definizioni precedenti.                                                             |
| `20270105150000_mcp_oauth`                                 | Crea tabelle per client, consensi, credenziali e chiavi OAuth.                       | Rimozione tabelle con perdita dei collegamenti registrati.                                                                   |
| `20270105160000_computer_own_connection`                   | Registra l'uso del proprio collegamento al computer.                                 | Rimozione colonne con perdita dei valori nuovi.                                                                              |
| `20270105160000_member_mcp_assignments`                    | Rende uniche le assegnazioni MCP per agente, servizio e persona.                     | Rimozione indice.                                                                                                            |
| `20270105160001_retire_bot_wide_mcp_key`                   | Rimuove l'unicità MCP per solo agente e servizio.                                    | Ricreazione previa verifica di eventuali duplicati.                                                                          |
| `20270105160002_mcp_card_history`                          | Indicizza le schede di approvazione MCP nella chat.                                  | Rimozione indice.                                                                                                            |
| `20270106090000_ai_data_declines`                          | Registra i rifiuti del consenso all'uso dei dati.                                    | Rimozione tabella con perdita dei rifiuti.                                                                                   |
| `20270107000000_computer_size_settings`                    | Registra dimensione computer per persona e spazio.                                   | Rimozione colonne con perdita delle preferenze.                                                                              |
| `20270107000100_computers_user_idx`                        | Indicizza i computer per proprietario.                                               | Rimozione indice.                                                                                                            |
| `20270107000200_link_plugin_submissions_to_claims`         | Collega richieste di pubblicazione e rivendicazioni.                                 | Rimozione relazione e indici con perdita dei collegamenti.                                                                   |
| `20270108000000_space_pause`                               | Registra la sospensione dello spazio.                                                | Rimozione delle colonne con perdita dello stato di pausa.                                                                    |
| `20270109000000_model_credit_audit_checkpoint`             | Salva il punto di controllo del registro crediti.                                    | Rimozione colonne con perdita del punto di controllo.                                                                        |
| `20270109000001_agent_skills_user_idx_concurrent`          | Indicizza le competenze per persona.                                                 | Rimozione indice.                                                                                                            |
| `20270109000002_runs_bot_lease_fence_idx_concurrent`       | Indicizza le assegnazioni dei lavori per agente.                                     | Rimozione indice.                                                                                                            |
| `20270109000003_first_account_setup`                       | Registra l'ora di creazione del primo account.                                       | Rimozione colonna con perdita della data.                                                                                    |
| `20270110000000_model_credit_grant`                        | Registra assegnazione e spesa del credito e aggiorna la scrittura nel registro.      | Ripristino del trigger e rimozione colonne con perdita dei nuovi stati.                                                      |
| `20270110000000_model_oauth_session_left`                  | Registra l'abbandono del collegamento a un fornitore di modelli.                     | Rimozione colonna con perdita della data.                                                                                    |
| `20270111000000_device_invocations`                        | Registra concessioni e richieste inviate ai dispositivi.                             | Rimozione tabelle con perdita di concessioni e richieste.                                                                    |
| `20270111000000_routine_failure_paused`                    | Marca le routine sospese per errore, comprese quelle individuate nei dati esistenti. | Ripristino dello schema con perdita della marcatura.                                                                         |
| `20270111100000_message_reply_quotes`                      | Archivia citazioni nelle risposte ai messaggi.                                       | Rimozione colonna con perdita delle citazioni.                                                                               |
| `20270112000000_message_pins`                              | Registra quando un messaggio è stato fissato.                                        | Rimozione della colonna con perdita dei fissaggi.                                                                            |
| `20270112000001_message_pins_idx_concurrent`               | Crea senza bloccare le scritture l’indice dei messaggi fissati.                      | Rimozione dell’indice.                                                                                                       |
| `20270112120000_message_history_search_with_products`      | Aggiunge un indice di ricerca della cronologia che include i risultati del lavoro.   | Rimozione indice.                                                                                                            |
| `20270112120100_drop_message_history_search_steps_idx`     | Rimuove l'indice della ricerca precedente.                                           | Ricreazione indice.                                                                                                          |
| `20270113120000_bot_model_credential`                      | Collega un agente a una credenziale per il modello nell'originale.                   | Rimozione del collegamento con perdita delle assegnazioni nuove. Il comportamento Koala va mantenuto durante l'integrazione. |

## Conflitti simulati

Ogni esito è sospeso per la fermata sull'importazione. Le scelte già indicate sopra restano valide per la ripresa.

| File                                                                             | Esito    |
| -------------------------------------------------------------------------------- | -------- |
| `.agents/skills/pr-watch/SKILL.md`                                               | Sospeso. |
| `.agents/skills/pr-watch/pr-digest`                                              | Sospeso. |
| `.agents/skills/pr-watch/pr-digest.test.ts`                                      | Sospeso. |
| `.agents/skills/translate/catalog-gaps.test.ts`                                  | Sospeso. |
| `.agents/skills/translate/catalog-gaps.ts`                                       | Sospeso. |
| `.agents/skills/ux-declutter/SKILL.md`                                           | Sospeso. |
| `.depot/workflows/test-suites.yml`                                               | Sospeso. |
| `.env.example`                                                                   | Sospeso. |
| `.github/scripts/changed-areas.sh`                                               | Sospeso. |
| `.github/scripts/changed-areas.test.py`                                          | Sospeso. |
| `.github/workflows/ci.yml`                                                       | Sospeso. |
| `.github/workflows/dependency-security.yml`                                      | Sospeso. |
| `.github/workflows/issue-triage.yml`                                             | Sospeso. |
| `.github/workflows/pr-screenshots.yml`                                           | Sospeso. |
| `.github/workflows/publish-server-image.yml`                                     | Sospeso. |
| `.github/workflows/release-desktop.yml`                                          | Sospeso. |
| `.github/workflows/release-google-play.yml`                                      | Sospeso. |
| `.github/workflows/review-bot.yml`                                               | Sospeso. |
| `.github/workflows/security.yml`                                                 | Sospeso. |
| `.github/workflows/test-suites.yml`                                              | Sospeso. |
| `AGENTS.md`                                                                      | Sospeso. |
| `apps/api/package.json`                                                          | Sospeso. |
| `apps/api/src/account/ai-consent.test.ts`                                        | Sospeso. |
| `apps/api/src/account/ai-consent.ts`                                             | Sospeso. |
| `apps/api/src/account/onboarding.test.ts`                                        | Sospeso. |
| `apps/api/src/app.ts`                                                            | Sospeso. |
| `apps/api/src/auth/request-session.ts`                                           | Sospeso. |
| `apps/api/src/bot-access/mcp-route.ts`                                           | Sospeso. |
| `apps/api/src/bots/agent-import-services.ts`                                     | Sospeso. |
| `apps/api/src/bots/agent-import.test.ts`                                         | Sospeso. |
| `apps/api/src/bots/agent-import.ts`                                              | Sospeso. |
| `apps/api/src/bots/agent-skills.ts`                                              | Sospeso. |
| `apps/api/src/calls/calls.test.ts`                                               | Sospeso. |
| `apps/api/src/calls/voice.test.ts`                                               | Sospeso. |
| `apps/api/src/calls/voice.ts`                                                    | Sospeso. |
| `apps/api/src/computers/computer-boot.test.ts`                                   | Sospeso. |
| `apps/api/src/computers/computer-control.ts`                                     | Sospeso. |
| `apps/api/src/content/pages.ts`                                                  | Sospeso. |
| `apps/api/src/content/search.test.ts`                                            | Sospeso. |
| `apps/api/src/database-outage-errors.test.ts`                                    | Sospeso. |
| `apps/api/src/email/model-connection-email.postgres.test.ts`                     | Sospeso. |
| `apps/api/src/env.ts`                                                            | Sospeso. |
| `apps/api/src/integrations/memory-provider-config.ts`                            | Sospeso. |
| `apps/api/src/integrations/plugin-installs.test.ts`                              | Sospeso. |
| `apps/api/src/integrations/plugin-submissions.test.ts`                           | Sospeso. |
| `apps/api/src/messaging/messaging-inbound.postgres.test.ts`                      | Sospeso. |
| `apps/api/src/messaging/messaging-inbound.ts`                                    | Sospeso. |
| `apps/api/src/models/router-model-credentials.test.ts`                           | Sospeso. |
| `apps/api/src/router-test-support.ts`                                            | Sospeso. |
| `apps/api/src/router.test.ts`                                                    | Sospeso. |
| `apps/api/src/router.ts`                                                         | Sospeso. |
| `apps/api/src/routes/account.ts`                                                 | Sospeso. |
| `apps/api/src/routes/boards.ts`                                                  | Sospeso. |
| `apps/api/src/routes/capabilities.ts`                                            | Sospeso. |
| `apps/api/src/routes/computer.ts`                                                | Sospeso. |
| `apps/api/src/routes/content.ts`                                                 | Sospeso. |
| `apps/api/src/routes/context.ts`                                                 | Sospeso. |
| `apps/api/src/routes/mcp.ts`                                                     | Sospeso. |
| `apps/api/src/routes/memory.ts`                                                  | Sospeso. |
| `apps/api/src/routes/models.ts`                                                  | Sospeso. |
| `apps/api/src/routes/pages.ts`                                                   | Sospeso. |
| `apps/api/src/routes/shared.ts`                                                  | Sospeso. |
| `apps/api/src/routes/threads-react.test.ts`                                      | Sospeso. |
| `apps/api/src/routes/threads.ts`                                                 | Sospeso. |
| `apps/api/src/routines/routines.ts`                                              | Sospeso. |
| `apps/api/src/threads/thread-image-admission.ts`                                 | Sospeso. |
| `apps/api/src/threads/thread-target.ts`                                          | Sospeso. |
| `apps/cli/package.json`                                                          | Sospeso. |
| `apps/cli/src/main.ts`                                                           | Sospeso. |
| `apps/desktop/package.json`                                                      | Sospeso. |
| `apps/desktop/src/main/i18n.test.ts`                                             | Sospeso. |
| `apps/desktop/src/main/i18n.ts`                                                  | Sospeso. |
| `apps/desktop/src/main/setup/setup-config.test.ts`                               | Sospeso. |
| `apps/desktop/src/main/setup/setup-config.ts`                                    | Sospeso. |
| `apps/desktop/src/main/setup/setup-window.ts`                                    | Sospeso. |
| `apps/desktop/src/main/updates/release-feed.test.ts`                             | Sospeso. |
| `apps/mobile/app/(settings)/models.tsx`                                          | Sospeso. |
| `apps/mobile/app/(settings)/voice.tsx`                                           | Sospeso. |
| `apps/mobile/app/bot-settings.tsx`                                               | Sospeso. |
| `apps/mobile/app/peer-chat.tsx`                                                  | Sospeso. |
| `apps/mobile/components/bots/group-avatar.tsx`                                   | Sospeso. |
| `apps/mobile/components/models/organization-model-settings.tsx`                  | Sospeso. |
| `apps/mobile/lib/auth/api-auth.ts`                                               | Sospeso. |
| `apps/mobile/lib/cards/ask-action-label.ts`                                      | Sospeso. |
| `apps/mobile/lib/models/model-settings.test.tsx`                                 | Sospeso. |
| `apps/mobile/lib/routines/routine-detail-status.test.tsx`                        | Sospeso. |
| `apps/web/e2e/bots/avatar-studio.spec.ts`                                        | Sospeso. |
| `apps/web/e2e/golden.spec.ts`                                                    | Sospeso. |
| `apps/web/e2e/settings/settings-shell.spec.ts`                                   | Sospeso. |
| `apps/web/package.json`                                                          | Sospeso. |
| `apps/web/src/App.tsx`                                                           | Sospeso. |
| `apps/web/src/components/integrations/agent-access.tsx`                          | Sospeso. |
| `apps/web/src/components/messages/ArtifactFileCard.tsx`                          | Sospeso. |
| `apps/web/src/components/messages/AskCard.tsx`                                   | Sospeso. |
| `apps/web/src/components/pages/PageViewHost.tsx`                                 | Sospeso. |
| `apps/web/src/components/settings/AccountDataSettings.tsx`                       | Sospeso. |
| `apps/web/src/components/settings/ApprovalRulesSettings.tsx`                     | Sospeso. |
| `apps/web/src/components/settings/SettingsRows.tsx`                              | Sospeso. |
| `apps/web/src/components/spaces/SpaceMembersSettings.test.tsx`                   | Sospeso. |
| `apps/web/src/components/spaces/SpaceMembersSettings.tsx`                        | Sospeso. |
| `apps/web/src/lib/composer/attachment-picker-accept.ts`                          | Sospeso. |
| `apps/web/src/lib/locale/relative-time.test.ts`                                  | Sospeso. |
| `apps/web/src/lib/routines/cron.test.ts`                                         | Sospeso. |
| `apps/web/src/pages/Shell.tsx`                                                   | Sospeso. |
| `apps/web/src/pages/auth/Auth.tsx`                                               | Sospeso. |
| `apps/web/src/pages/model-settings/ModelSettingsOverlay.tsx`                     | Sospeso. |
| `apps/web/src/pages/model-settings/compatible-model-fields.tsx`                  | Sospeso. |
| `apps/web/src/pages/model-settings/organization-model-settings.tsx`              | Sospeso. |
| `apps/web/src/pages/model-settings/use-model-connection-form.ts`                 | Sospeso. |
| `apps/web/src/pages/model-settings/use-model-settings.ts`                        | Sospeso. |
| `apps/web/src/pages/onboarding/Onboarding.test.tsx`                              | Sospeso. |
| `apps/web/src/pages/onboarding/Onboarding.tsx`                                   | Sospeso. |
| `apps/web/src/pages/onboarding/model-step.tsx`                                   | Sospeso. |
| `apps/web/src/pages/onboarding/use-onboarding-model.ts`                          | Sospeso. |
| `apps/web/src/pages/settings/AccountSettingsOverlay.tsx`                         | Sospeso. |
| `apps/web/src/pages/settings/MemorySettingsOverlay.test.tsx`                     | Sospeso. |
| `apps/web/src/pages/settings/MemorySettingsOverlay.tsx`                          | Sospeso. |
| `apps/web/src/pages/settings/SettingsOverlay.test.tsx`                           | Sospeso. |
| `apps/web/src/pages/settings/SettingsOverlay.tsx`                                | Sospeso. |
| `apps/web/src/pages/settings/UsageSettingsPanel.tsx`                             | Sospeso. |
| `apps/web/src/pages/settings/VoiceSettingsOverlay.model-connection.test.tsx`     | Sospeso. |
| `apps/web/src/pages/settings/VoiceSettingsOverlay.recovery.test.tsx`             | Sospeso. |
| `apps/web/src/pages/settings/VoiceSettingsOverlay.tsx`                           | Sospeso. |
| `apps/web/src/pages/shell/bots/avatar-studio-popover.tsx`                        | Sospeso. |
| `apps/web/src/pages/shell/bots/bot-panel.tsx`                                    | Sospeso. |
| `apps/web/src/pages/shell/bots/bot-settings.test.tsx`                            | Sospeso. |
| `apps/web/src/pages/shell/chat/chat-header.tsx`                                  | Sospeso. |
| `apps/web/src/pages/shell/chat/message-view.tsx`                                 | Sospeso. |
| `apps/web/src/pages/shell/chat/transcript.tsx`                                   | Sospeso. |
| `apps/web/src/pages/shell/composer/composer.tsx`                                 | Sospeso. |
| `apps/web/src/pages/shell/composer/use-composer-actions.ts`                      | Sospeso. |
| `apps/web/src/pages/shell/shell-overlays.tsx`                                    | Sospeso. |
| `apps/web/src/pages/shell/sidebar/sidebar-header.tsx`                            | Sospeso. |
| `apps/web/src/pages/shell/sidebar/sidebar-roster.tsx`                            | Sospeso. |
| `apps/web/src/pages/shell/sidebar/use-space-roster.ts`                           | Sospeso. |
| `apps/web/src/pages/shell/use-browser-notifications.ts`                          | Sospeso. |
| `apps/web/src/pages/shell/use-reported-ui-locale.test.tsx`                       | Sospeso. |
| `apps/web/src/pages/shell/use-reported-ui-locale.ts`                             | Sospeso. |
| `apps/web/src/pages/space/KnowledgeSection.tsx`                                  | Sospeso. |
| `apps/worker/src/index.ts`                                                       | Sospeso. |
| `apps/www/vercel.json`                                                           | Sospeso. |
| `infra/compose/docker-compose.images.yml`                                        | Sospeso. |
| `infra/compose/docker-compose.prod.docker.yml`                                   | Sospeso. |
| `infra/compose/docker-compose.standalone.yml`                                    | Sospeso. |
| `infra/compose/docker-compose.yml`                                               | Sospeso. |
| `infra/sandboxes/computer/rakazo-page-browser`                                   | Sospeso. |
| `infra/sandboxes/supervisor/src/computer-gpu.test.ts`                            | Sospeso. |
| `infra/sandboxes/supervisor/src/computer-spec.test.ts`                           | Sospeso. |
| `infra/updater/src/compose-env.test.ts`                                          | Sospeso. |
| `packages/adapters/package.json`                                                 | Sospeso. |
| `packages/adapters/src/approvals/approval-ask.ts`                                | Sospeso. |
| `packages/adapters/src/bots/child-bot-settings.ts`                               | Sospeso. |
| `packages/adapters/src/computers/host/user-device-gateway.ts`                    | Sospeso. |
| `packages/adapters/src/index.ts`                                                 | Sospeso. |
| `packages/adapters/src/mcp/mcp-connector.test.ts`                                | Sospeso. |
| `packages/adapters/src/mcp/mcp-connector.ts`                                     | Sospeso. |
| `packages/adapters/src/media/media-sources.test.ts`                              | Sospeso. |
| `packages/adapters/src/memory/memory-context.prompt.ts`                          | Sospeso. |
| `packages/adapters/src/memory/memory-context.test.ts`                            | Sospeso. |
| `packages/adapters/src/memory/memory-context.ts`                                 | Sospeso. |
| `packages/adapters/src/memory/memory-provider-factory.ts`                        | Sospeso. |
| `packages/adapters/src/memory/memory-tools.ts`                                   | Sospeso. |
| `packages/adapters/src/messaging/messaging-delivery.ts`                          | Sospeso. |
| `packages/adapters/src/messaging/team-chat/team-chat-judge.ts`                   | Sospeso. |
| `packages/adapters/src/models/credits/model-credit-observer.test.ts`             | Sospeso. |
| `packages/adapters/src/models/model-roles.test-support.ts`                       | Sospeso. |
| `packages/adapters/src/models/model-roles.test.ts`                               | Sospeso. |
| `packages/adapters/src/models/model-roles.ts`                                    | Sospeso. |
| `packages/adapters/src/models/model-selection.test.ts`                           | Sospeso. |
| `packages/adapters/src/models/model-selection.ts`                                | Sospeso. |
| `packages/adapters/src/pages/page-revision.ts`                                   | Sospeso. |
| `packages/adapters/src/providers/agent-cli/antigravity/antigravity-agent.ts`     | Sospeso. |
| `packages/adapters/src/providers/computer/kubernetes/kubernetes-sandbox.test.ts` | Sospeso. |
| `packages/adapters/src/providers/web/keenable/keenable-web.ts`                   | Sospeso. |
| `packages/adapters/src/providers/web/keyless-http/keyless-http-web.ts`           | Sospeso. |
| `packages/adapters/src/providers/web/parallel/parallel-web.test.ts`              | Sospeso. |
| `packages/adapters/src/providers/web/parallel/parallel-web.ts`                   | Sospeso. |
| `packages/adapters/src/routines/routine-watch.test.ts`                           | Sospeso. |
| `packages/adapters/src/routines/routine-watch.ts`                                | Sospeso. |
| `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts`               | Sospeso. |
| `packages/adapters/src/runs/assembly/run-assembly-context.ts`                    | Sospeso. |
| `packages/adapters/src/runs/assembly/run-assembly-history.ts`                    | Sospeso. |
| `packages/adapters/src/runs/assembly/run-assembly-records.ts`                    | Sospeso. |
| `packages/adapters/src/runs/assembly/run-instructions.prompt.ts`                 | Sospeso. |
| `packages/adapters/src/runs/assembly/run-runtime.ts`                             | Sospeso. |
| `packages/adapters/src/runs/assembly/run-trust.ts`                               | Sospeso. |
| `packages/adapters/src/runs/executor/executor-backup-start.test.ts`              | Sospeso. |
| `packages/adapters/src/runs/executor/executor-lazy-computer.test.ts`             | Sospeso. |
| `packages/adapters/src/runs/executor/executor-readonly-approval.test.ts`         | Sospeso. |
| `packages/adapters/src/runs/executor/executor-shared-space-authors.test.ts`      | Sospeso. |
| `packages/adapters/src/runs/executor/executor-user-progress.test.ts`             | Sospeso. |
| `packages/adapters/src/runs/executor/executor.test.ts`                           | Sospeso. |
| `packages/adapters/src/runs/lifecycle/run-notifications.ts`                      | Sospeso. |
| `packages/adapters/src/runs/lifecycle/stuck-work.ts`                             | Sospeso. |
| `packages/adapters/src/runs/tools/run-tool-gate.ts`                              | Sospeso. |
| `packages/adapters/src/runs/tools/run-tool-selection.ts`                         | Sospeso. |
| `packages/adapters/src/runs/tools/run-tools-files.postgres.test.ts`              | Sospeso. |
| `packages/adapters/src/runs/tools/run-tools-files.ts`                            | Sospeso. |
| `packages/adapters/src/runs/tools/run-tools-memory.test.ts`                      | Sospeso. |
| `packages/adapters/src/runs/tools/run-tools-memory.ts`                           | Sospeso. |
| `packages/adapters/src/runs/tools/run-tools-tasks.ts`                            | Sospeso. |
| `packages/adapters/src/runs/tools/run-tools.ts`                                  | Sospeso. |
| `packages/adapters/src/runs/turn/run-model-start.test.ts`                        | Sospeso. |
| `packages/adapters/src/runs/turn/run-model-start.ts`                             | Sospeso. |
| `packages/adapters/src/runs/turn/run-model-turn.ts`                              | Sospeso. |
| `packages/adapters/src/runs/turn/run-model.ts`                                   | Sospeso. |
| `packages/adapters/src/runs/turn/run-turn-images.ts`                             | Sospeso. |
| `packages/adapters/src/runs/wakeups/background-job-handlers.test.ts`             | Sospeso. |
| `packages/adapters/src/runs/wakeups/background-job-handlers.ts`                  | Sospeso. |
| `packages/adapters/src/runtime/pi/models/model-auth-resolution.ts`               | Sospeso. |
| `packages/adapters/src/runtime/pi/models/pi-local-provider.ts`                   | Sospeso. |
| `packages/adapters/src/runtime/pi/models/pi-oauth-ended.test.ts`                 | Sospeso. |
| `packages/adapters/src/runtime/pi/models/pi-oauth.ts`                            | Sospeso. |
| `packages/adapters/src/runtime/pi/pi-runtime-error.test.ts`                      | Sospeso. |
| `packages/adapters/src/runtime/pi/stream/pi-runtime-stream.ts`                   | Sospeso. |
| `packages/adapters/src/tasks/background-helpers.test.ts`                         | Sospeso. |
| `packages/adapters/src/tasks/ticket-changes.ts`                                  | Sospeso. |
| `packages/adapters/src/tasks/ticket-context.ts`                                  | Sospeso. |
| `packages/adapters/src/tasks/ticket-tools.test.ts`                               | Sospeso. |
| `packages/adapters/src/tasks/ticket-tools.ts`                                    | Sospeso. |
| `packages/adapters/src/tools/builtin-conversation.tool-definition.ts`            | Sospeso. |
| `packages/adapters/src/tools/builtin-fleet.tool-definition.ts`                   | Sospeso. |
| `packages/adapters/src/tools/builtin-tool-bridge.test.ts`                        | Sospeso. |
| `packages/adapters/src/tools/builtin-tool-bridge.ts`                             | Sospeso. |
| `packages/adapters/src/tools/builtin.tool-definition.ts`                         | Sospeso. |
| `packages/adapters/src/tools/fleet-tools.test.ts`                                | Sospeso. |
| `packages/adapters/src/tools/skill-tools.ts`                                     | Sospeso. |
| `packages/adapters/src/web/web-provider-factory.ts`                              | Sospeso. |
| `packages/adapters/src/web/web-ssrf.ts`                                          | Sospeso. |
| `packages/auth/package.json`                                                     | Sospeso. |
| `packages/auth/src/email.test.ts`                                                | Sospeso. |
| `packages/auth/src/index.ts`                                                     | Sospeso. |
| `packages/contracts/package.json`                                                | Sospeso. |
| `packages/contracts/src/account/app-locale.test.ts`                              | Sospeso. |
| `packages/contracts/src/artifacts/artifacts-rpc.ts`                              | Sospeso. |
| `packages/contracts/src/bots/bot-memory.ts`                                      | Sospeso. |
| `packages/contracts/src/bots/builtin-tools.ts`                                   | Sospeso. |
| `packages/contracts/src/index.ts`                                                | Sospeso. |
| `packages/contracts/src/integrations/agent-import.ts`                            | Sospeso. |
| `packages/contracts/src/models/voice-connection-ui.ts`                           | Sospeso. |
| `packages/contracts/src/rpc/app-contract.ts`                                     | Sospeso. |
| `packages/contracts/src/threads/message-blocks.ts`                               | Sospeso. |
| `packages/core/src/avatars/notification-avatar.ts`                               | Sospeso. |
| `packages/core/src/bots/bot-messages.prompt.ts`                                  | Sospeso. |
| `packages/core/src/bots/bot-messages.test.ts`                                    | Sospeso. |
| `packages/core/src/composer/composer-mentions.ts`                                | Sospeso. |
| `packages/core/src/index.ts`                                                     | Sospeso. |
| `packages/core/src/runs/action-approval.ts`                                      | Sospeso. |
| `packages/core/src/runs/run-error.test.ts`                                       | Sospeso. |
| `packages/core/src/runs/run-error.ts`                                            | Sospeso. |
| `packages/db/prisma/schema.prisma`                                               | Sospeso. |
| `packages/db/src/account/account-export.ts`                                      | Sospeso. |
| `packages/db/src/artifacts/artifact-versions.ts`                                 | Sospeso. |
| `packages/db/src/speech/costs.ts`                                                | Sospeso. |
| `packages/db/src/threads/messages.ts`                                            | Sospeso. |
| `packages/db/src/threads/thread-ask.ts`                                          | Sospeso. |
| `packages/db/src/threads/unread-inbox-chats.postgres.test.ts`                    | Sospeso. |
| `packages/db/src/threads/unread-inbox-chats.ts`                                  | Sospeso. |
| `packages/i18n/locales/de/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/en/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/es/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/fr/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/he/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/hi/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/ja/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/ko/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/nl/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/pl/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/pt-BR/messages.po`                                        | Sospeso. |
| `packages/i18n/locales/ru/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/th/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/tr/messages.po`                                           | Sospeso. |
| `packages/i18n/locales/zh-CN/messages.po`                                        | Sospeso. |
| `packages/i18n/locales/zh-TW/messages.po`                                        | Sospeso. |
| `packages/testkit/src/evals/suites/memory.test.ts`                               | Sospeso. |
| `packages/testkit/src/evals/suites/memory.ts`                                    | Sospeso. |
| `packages/testkit/src/product/authorization.test.ts`                             | Sospeso. |
| `packages/testkit/src/runtime/parallel-web.test.ts`                              | Sospeso. |
| `packages/ui-web/src/bot-avatar.tsx`                                             | Sospeso. |
| `packages/ui-web/src/group-avatar.tsx`                                           | Sospeso. |
| `pnpm-lock.yaml`                                                                 | Sospeso. |
| `scripts/checks/import-boundaries.allowlist.json`                                | Sospeso. |
| `vitest.config.ts`                                                               | Sospeso. |
