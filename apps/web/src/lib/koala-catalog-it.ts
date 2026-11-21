import { i18n as activeI18n } from "@lingui/core";
import { useLingui } from "@lingui/react/macro";

/**
 * Koala fork, collaudo 21/11/2026: the catalog of Collegamenti and Competenze arrives in English
 * (plugin registries read live, built-in skills). Italian descriptions of the entries shown,
 * faithful to the originals, keyed by their exact English text: a description the registry
 * changes falls back to its own words instead of showing a translation of something else.
 */
const IT: Readonly<Record<string, string>> = {
  "AI video generator and AI video editor. Go from text to video, image to video, or script to video, then export an MP4.":
    "Generatore e montatore di video con l'IA. Passa dal testo al video, dall'immagine al video o dal copione al video, poi esporta un MP4.",
  "Add Grok voice to an app: realtime speech-to-speech, speech-to-text dictation, text-to-speech read-aloud, and a log-driven fix loop for voice sessions.":
    "Aggiunge la voce di Grok a un'app: voce a voce in tempo reale, dettatura da voce a testo, lettura ad alta voce da testo a voce, e un ciclo di correzione guidato dai log per le sessioni vocali.",
  "Adversarial review of a diff/PR/plan. Review only; never applies fixes.":
    "Revisione critica di un diff, di una PR o di un piano. Solo revisione: non applica mai correzioni.",
  "Brainstorm business names and check domain availability, pricing, and checkout links on Squarespace.":
    "Su Squarespace propone nomi per l'attività e controlla disponibilità, prezzo e link di acquisto dei domini.",
  "Brainstorm domain names and check availability.":
    "Propone nomi di dominio e ne controlla la disponibilità.",
  "Browse and automate the web with TinyFish: run multi-step web automations, search the web, extract clean page content, and drive remote stealth browser sessions.":
    "Naviga e automatizza il web con TinyFish: esegue automazioni web in più passi, cerca nel web, estrae il contenuto pulito delle pagine e guida sessioni remote di browser nascosto.",
  "Build and deploy Base44 full-stack apps with CLI project management and JavaScript/TypeScript SDK development skills.":
    "Crea e pubblica app full-stack Base44, con competenze per gestire i progetti dalla CLI e sviluppare con l'SDK JavaScript/TypeScript.",
  "Build apps, scripts, and automations with the TypeScript SDK.":
    "Crea app, script e automazioni con l'SDK TypeScript.",
  "Build campaigns, manage segments, and query people.":
    "Crea campagne, gestisce segmenti e interroga le persone.",
  "Build forms, analyze responses, and manage contacts.":
    "Crea moduli, analizza le risposte e gestisce i contatti.",
  "Build, manage, and deploy Wix sites and apps (MCP Server + Skills). Includes CLI development skills and Wix MCP server for site management, eCommerce, CMS, dashboard extensions, and more.":
    "Crea, gestisce e pubblica siti e app Wix (server MCP e competenze). Comprende competenze per lo sviluppo con la CLI e il server MCP di Wix per gestire il sito, il commercio elettronico, il CMS, le estensioni della dashboard e altro.",
  "CLI-backed repo compatibility scans plus agents that audit startup, validation, and docs against reality.":
    "Controlli di compatibilità del repository basati su CLI, più agenti che verificano avvio, validazione e documentazione rispetto alla realtà.",
  "Cal.com scheduling integration (hosted MCP server + skill). Check availability, book, reschedule and cancel meetings, manage event types, schedules, attendees and team memberships, and reach any Cal.com API v2 operation. Sign in with your Cal.com account; no API key needed.":
    "Integrazione con il calendario di Cal.com (server MCP ospitato e competenza). Controlla la disponibilità, prenota, sposta e annulla riunioni, gestisce tipi di evento, orari, partecipanti e membri del team, e raggiunge ogni operazione dell'API v2 di Cal.com. Si accede con l'account Cal.com; non serve una chiave API.",
  "Capture, search, and organize notes and collections.":
    "Raccoglie, cerca e organizza note e raccolte.",
  "Check availability and book, cancel, or reschedule.":
    "Controlla la disponibilità e prenota, annulla o sposta appuntamenti.",
  "Check balances, get quotes, and preview or place trades.":
    "Controlla i saldi, ottiene quotazioni e prepara o esegue operazioni.",
  "Connect your Eight Sleep account to see your sleep scores, stages and heart metrics, check your Pod's status and temperature settings, and manage your alarms and your side of the Pod, with your approval for each change.":
    "Collega l'account Eight Sleep per vedere punteggi del sonno, fasi e dati del cuore, controllare stato e temperature del Pod, e gestire le sveglie e il tuo lato del Pod, con la tua approvazione per ogni modifica.",
  "Connect your Expensify account so Grok can search your expenses, reports, receipts, and invoices to answer questions about your spending. You'll share the Expensify data your account can already see. Access is read-only, and you can revoke it anytime.":
    "Collega l'account Expensify perché Grok possa cercare spese, note spese, ricevute e fatture e rispondere a domande sulle tue spese. Condividi i dati Expensify che il tuo account vede già. L'accesso è in sola lettura e puoi revocarlo quando vuoi.",
  "Connect your Strava account so Grok can read your activities, stats, and athlete profile to answer questions about your training. You'll share your profile and activity data, including private activities. Access is read-only, and you can disconnect anytime from Strava's My Apps settings.":
    "Collega l'account Strava perché Grok possa leggere attività, statistiche e profilo da atleta e rispondere a domande sui tuoi allenamenti. Condividi profilo e dati delle attività, comprese quelle private. L'accesso è in sola lettura e puoi scollegarlo quando vuoi dalle impostazioni My Apps di Strava.",
  "Create and edit forms, then read submissions.":
    "Crea e modifica moduli, poi ne legge le risposte.",
  "Create and run persistent agent runtimes, publish ports, and manage egress, checkpoints, and images in Runta.":
    "In Runta crea ed esegue ambienti persistenti per agenti, pubblica porte e gestisce traffico in uscita, punti di ripristino e immagini.",
  "Create, find, and complete tasks and projects.": "Crea, trova e completa attività e progetti.",
  "Datadog observability integration. Query logs, metrics, traces, and profiles, search and manage monitors, dashboards, and incidents, and investigate issues directly from Grok.":
    "Integrazione con l'osservabilità di Datadog. Interroga log, metriche, tracce e profili, cerca e gestisce monitor, dashboard e incidenti, e analizza i problemi direttamente da Grok.",
  "Dylan's agent style on top of pstack: root causes over symptom patches, The Algorithm before design, terse verified delivery, a PR review that fits in a paste, and Figma-to-UI with a visual judge.":
    "Lo stile di agente di Dylan sopra pstack: cause profonde invece di toppe sui sintomi, The Algorithm prima del disegno, consegne brevi e verificate, una revisione di PR che sta in un incolla, e da Figma all'interfaccia con un giudice visivo.",
  "Enrich people and companies, run AI research agents.":
    "Arricchisce i dati di persone e aziende, esegue agenti di ricerca con l'IA.",
  "Exa is the fastest and most accurate web search for AI. It searches the web in real time, reads relevant pages, and answers with up-to-date sources. Use it to find the latest code docs, news, company information, and much more. Use the exa-search skill for deep research, and sign up for Exa to get free credits.":
    "Exa è la ricerca web per l'IA più veloce e precisa. Cerca nel web in tempo reale, legge le pagine pertinenti e risponde con fonti aggiornate. Usala per trovare la documentazione di codice più recente, notizie, informazioni sulle aziende e molto altro. Usa la competenza exa-search per ricerche approfondite, e iscriviti a Exa per avere crediti gratuiti.",
  "Generate presentations, documents, and webpages.":
    "Genera presentazioni, documenti e pagine web.",
  "Give Grok a real cloud browser via Skyvern's hosted MCP server. Open pages, click, type, fill forms, upload files, read page content, take screenshots, and inspect console and network activity on live websites, including logged-in ones through stored credentials. Sign in with your Skyvern account on first connection; no API key needed.":
    "Dà a Grok un vero browser nel cloud con il server MCP ospitato di Skyvern. Apre pagine, clicca, scrive, compila moduli, carica file, legge il contenuto delle pagine, fa schermate ed esamina console e attività di rete su siti reali, anche quelli con accesso tramite credenziali salvate. Si accede con l'account Skyvern alla prima connessione; non serve una chiave API.",
  "HTML/CSS to Image API integration with a hosted OAuth MCP server and purpose-built skills. Generate images and PDFs, capture webpages, work with reusable templates, manage rendering resources, and automate dynamic Open Graph images—without managing a browser.":
    "Integrazione con l'API HTML/CSS to Image, con un server MCP ospitato con OAuth e competenze dedicate. Genera immagini e PDF, cattura pagine web, lavora con modelli riutilizzabili, gestisce le risorse di disegno e automatizza le immagini Open Graph dinamiche, senza gestire un browser.",
  "Helena is an AI marketer that learns your business and plans, launches, and optimizes campaigns across SEO, ads, social, and email.":
    "Helena è una addetta al marketing basata sull'IA che impara la tua attività e pianifica, avvia e ottimizza campagne su SEO, annunci, social ed email.",
  "How Koala agents, chats, space permissions and shared memory work":
    "Come funzionano agenti, chat, permessi dello spazio e memoria condivisa di Koala",
  "Inspect and manage feature gates, experiments, dynamic configs, and metrics.":
    "Esamina e gestisce feature gate, esperimenti, configurazioni dinamiche e metriche.",
  "Keep your coding agent up to date with modern web platform best practices":
    "Tiene il tuo agente di programmazione aggiornato sulle buone pratiche moderne della piattaforma web.",
  "Let Grok Bot reach MCP servers on your private Tailscale network: connect your own tailnet, or your team's company tailnets turned on by a team admin, with each member using their own device.":
    "Permette a Grok Bot di raggiungere server MCP nella tua rete privata Tailscale: collega la tua tailnet oppure le tailnet aziendali del team attivate da un amministratore, con ogni membro che usa il proprio dispositivo.",
  "Live web and news search, broad multi-angle search, and clean URL extraction via Octen's hosted MCP server. Connects over HTTP and authorizes with OAuth in the browser — nothing to install, no API key to paste.":
    "Ricerca web e di notizie dal vivo, ricerca ampia da più punti di vista ed estrazione pulita da URL con il server MCP ospitato di Octen. Si collega via HTTP e autorizza con OAuth nel browser: niente da installare, nessuna chiave API da incollare.",
  "Look up orders and customers, create and process returns, work support tickets, review marketing campaigns and automations, manage fulfillment and inventory, and build analytics reports in Redo.":
    "In Redo cerca ordini e clienti, crea e gestisce resi, lavora le richieste di assistenza, esamina campagne e automazioni di marketing, gestisce spedizioni e magazzino, e crea rapporti di analisi.",
  "Manage TikTok ad campaigns, ad groups, ads, audiences, creatives, and reports.":
    "Gestisce campagne pubblicitarie, gruppi di annunci, annunci, pubblici, creatività e rapporti di TikTok.",
  "Manage profiles, segments, campaigns, and flows.":
    "Gestisce profili, segmenti, campagne e flussi.",
  "Manage short-term rental properties, reservations, calendars, guest messages, tasks, payouts, and owner statements in Hospitable.":
    "Gestisce in Hospitable affitti brevi: immobili, prenotazioni, calendari, messaggi agli ospiti, attività, pagamenti e rendiconti ai proprietari.",
  "Manage social media with Buffer: draft, schedule, and publish posts across connected channels, manage the queue and ideas, and review post performance.":
    "Gestisce i social con Buffer: scrive, programma e pubblica post sui canali collegati, gestisce la coda e le idee, e controlla i risultati dei post.",
  "Manage subscribers, groups, campaigns, and automations.":
    "Gestisce iscritti, gruppi, campagne e automazioni.",
  "Manage your Trello workspace from chat: browse and create boards, view and move lists, create, update, move, archive, and complete cards with labels and due dates, manage checklists, capture Inbox cards, schedule Planner focus time, and search across boards.":
    "Gestisce lo spazio di lavoro Trello dalla chat: sfoglia e crea bacheche, vede e sposta liste, crea, aggiorna, sposta, archivia e completa schede con etichette e scadenze, gestisce checklist, raccoglie schede in Inbox, programma tempo di concentrazione in Planner e cerca in tutte le bacheche.",
  "Neon Serverless Postgres integration (MCP Server + Skills). Get started with Neon, manage projects and databases, pick connection methods, and create branches for migration testing and isolated development.":
    "Integrazione con Neon Serverless Postgres (server MCP e competenze). Per iniziare con Neon, gestire progetti e database, scegliere il modo di connessione e creare rami per provare le migrazioni e sviluppare in isolamento.",
  "Official Axiom observability integration (MCP Server + Skills). Query logs and metrics with APL, run hypothesis-driven SRE investigations, build dashboards, manage monitors and alerts, translate Splunk SPL queries, and analyze and optimize costs.":
    "Integrazione ufficiale con l'osservabilità di Axiom (server MCP e competenze). Interroga log e metriche con APL, conduce indagini SRE guidate da ipotesi, crea dashboard, gestisce monitor e avvisi, traduce query Splunk SPL, e analizza e ottimizza i costi.",
  "Official Clerk integration. Add Clerk authentication and user management with framework-specific setup, organizations, billing, webhooks, and testing guidance, and manage Clerk applications, users, and instance configuration.":
    "Integrazione ufficiale di Clerk. Aggiunge autenticazione e gestione degli utenti Clerk con istruzioni di configurazione per ogni framework, organizzazioni, fatturazione, webhook e prove, e gestisce applicazioni, utenti e configurazione delle istanze Clerk.",
  "Official Expo plugin for building, testing with iOS and Android cloud simulators, deploying, and monitoring apps on Android, iOS, and web.":
    "Plugin ufficiale di Expo per creare app, provarle con simulatori iOS e Android nel cloud, pubblicarle e monitorarle su Android, iOS e web.",
  "Official Figma MCP server and skills for design-to-code workflows. Read design context from Figma files, implement designs, use Code Connect, write to the canvas, and generate Figma designs from web pages.":
    "Server MCP e competenze ufficiali di Figma per passare dal disegno al codice. Legge il contesto dei file Figma, realizza i disegni, usa Code Connect, scrive sulla tela e genera disegni Figma da pagine web.",
  "Official Pi Security integration (MCP Server + Skills). Investigate findings, review security posture, get remediation guidance, start design reviews, import Markdown reports, and apply secure-development guidance.":
    "Integrazione ufficiale di Pi Security (server MCP e competenze). Esamina i rilevamenti, valuta il livello di sicurezza, dà indicazioni per la correzione, avvia revisioni del disegno, importa rapporti in Markdown e applica le indicazioni per lo sviluppo sicuro.",
  "Official Quo MCP for Grok Build. Send individual, group, or bulk SMS; manage contacts and tasks; review message history and call transcripts; and follow up on missed calls through Quo's hosted OAuth MCP server.":
    "MCP ufficiale di Quo per Grok Build. Invia SMS singoli, di gruppo o di massa; gestisce contatti e attività; esamina lo storico dei messaggi e le trascrizioni delle chiamate; e richiama le chiamate perse tramite il server MCP ospitato di Quo con OAuth.",
  "Official Supabase plugin for Grok Build with bundled Supabase skills and MCP access for project management, database work, auth, storage, and Postgres best practices.":
    "Plugin ufficiale di Supabase per Grok Build, con competenze Supabase incluse e accesso MCP per gestire progetti, database, autenticazione, archiviazione e buone pratiche Postgres.",
  "Official plugin for MongoDB Atlas (Managed MCP Server + Skills). Sign in with your Atlas account to explore data, manage collections, optimize queries, generate reliable code with MongoDB best practices, and manage Atlas resources such as clusters, projects, database users, and network access.":
    "Plugin ufficiale per MongoDB Atlas (server MCP gestito e competenze). Si accede con l'account Atlas per esplorare i dati, gestire collezioni, ottimizzare query, generare codice affidabile con le buone pratiche MongoDB e gestire le risorse Atlas come cluster, progetti, utenti del database e accesso di rete.",
  "Omneky ads, analytics, product catalogue, and creative generation. Sign in with an Omneky account to launch and manage campaigns from Grok.":
    "Annunci, analisi, catalogo prodotti e generazione di creatività di Omneky. Si accede con un account Omneky per avviare e gestire campagne da Grok.",
  "Patterns for designing CLIs that coding agents can run reliably: flags, help with examples, pipelines, errors, idempotency, dry-run.":
    "Schemi per progettare CLI che gli agenti di programmazione possano usare in modo affidabile: opzioni, aiuto con esempi, pipeline, errori, idempotenza, prova a vuoto.",
  "Plan and publish social posts, pull metrics and reports, and manage inbox, reviews, and ads across your Metricool brands.":
    "Pianifica e pubblica post social, estrae metriche e rapporti, e gestisce posta in arrivo, recensioni e annunci di tutti i tuoi marchi Metricool.",
  "Pull source-linked financials, filings, ratios, prices, segments, KPIs, ownership, fund letters, and news from Fiscal.ai.":
    "Estrae da Fiscal.ai dati finanziari, documenti depositati, indici, prezzi, segmenti, KPI, assetti proprietari, lettere dei fondi e notizie, con il collegamento alla fonte.",
  "Pull source-linked fundamentals, KPIs, filings, and prices.":
    "Estrae dati fondamentali, KPI, documenti depositati e prezzi, con il collegamento alla fonte.",
  "Query FactSet fundamentals, prices, estimates, ownership, and company data.":
    "Interroga dati fondamentali, prezzi, stime, assetti proprietari e dati aziendali di FactSet.",
  "Query S&P Capital IQ financials, prices, and transcripts.":
    "Interroga dati finanziari, prezzi e trascrizioni di S&P Capital IQ.",
  "Query events, funnels, flows, and retention in Mixpanel, and manage dashboards, cohorts, experiments, and feature flags.":
    "Interroga eventi, funnel, flussi e fidelizzazione in Mixpanel, e gestisce dashboard, coorti, esperimenti e feature flag.",
  "Query expenses, receipts, bills, cards, and travel.":
    "Interroga spese, ricevute, fatture da pagare, carte e viaggi.",
  "Query expenses, travel bookings, policies, and cards.":
    "Interroga spese, prenotazioni di viaggio, regole e carte.",
  "Query financial reports and manage customers, invoices, bills, contracts, and vendors in Rillet.":
    "Interroga rapporti finanziari e gestisce clienti, fatture emesse, fatture da pagare, contratti e fornitori in Rillet.",
  "Query recruiting analytics, shortlists, and sourcing agents.":
    "Interroga analisi sulla selezione, liste ristrette e agenti di ricerca dei candidati.",
  "QuickBooks turns your business's financial data into clear, decision-ready insights, and now takes action on it too. Analyze profitability, cash flow, and balance sheet health, and benchmark your performance against similar businesses in your industry and region. See who owes you money and which bills are coming due with A/R and A/P aging, and break down sales by customer or product to find what is driving revenue. Create, update, send, duplicate, and schedule invoices and estimates. Add customers and products, generate, and send payment links and reminders, always with a clear preview and your confirmation before anything is sent. Get fast read-only answers on payroll and QuickBooks Capital. Look up payroll details, and when you need to, add an employee or set base pay. Check your QuickBooks Capital loans and peer lending benchmarks.":
    "QuickBooks trasforma i dati finanziari della tua azienda in informazioni chiare e pronte per decidere, e ora agisce anche su di essi. Analizza redditività, flussi di cassa e solidità dello stato patrimoniale, e confronta i tuoi risultati con aziende simili del tuo settore e della tua zona. Vedi chi ti deve denaro e quali fatture stanno per scadere con lo scadenzario di crediti e debiti, e scomponi le vendite per cliente o prodotto per capire che cosa porta ricavi. Crea, aggiorna, invia, duplica e programma fatture e preventivi. Aggiunge clienti e prodotti, genera e invia link di pagamento e solleciti, sempre con un'anteprima chiara e la tua conferma prima di inviare qualcosa. Risposte rapide in sola lettura su buste paga e QuickBooks Capital. Consulta i dettagli delle buste paga e, se serve, aggiunge un dipendente o imposta la retribuzione base. Controlla i prestiti QuickBooks Capital e i confronti sui prestiti tra pari.",
  "Read and capture company knowledge, projects, policies, files, and skills, message teammates and bots, and call governed integrations in HQ by Indigo.":
    "Legge e raccoglie conoscenza aziendale, progetti, regole, file e competenze, scrive a colleghi e bot, e usa le integrazioni controllate in HQ di Indigo.",
  "Read call activity, AI call notes, SMS, voicemail, and fax, and send SMS.":
    "Legge attività delle chiamate, note delle chiamate fatte con l'IA, SMS, segreteria e fax, e invia SMS.",
  "Read team chats and posts, send messages, and manage teams, tasks, and notes.":
    "Legge chat e post del team, invia messaggi e gestisce team, attività e note.",
  "Read tracked competitors, competitive intelligence reports, change logs, evidence, social mentions, and market feeds for your products, and browse LMTY's public Markets, event timelines, and company, product, and person profiles.":
    "Legge i concorrenti seguiti, i rapporti di intelligence competitiva, i registri delle modifiche, le prove, le menzioni social e i feed di mercato per i tuoi prodotti, e consulta i Markets pubblici di LMTY, le cronologie degli eventi e i profili di aziende, prodotti e persone.",
  "Read your Questrade portfolio, get live market data, and discuss potential trades.":
    "Legge il portafoglio Questrade, ottiene dati di mercato in tempo reale e discute possibili operazioni.",
  "Read your net worth, accounts, holdings, spending, and budgets.":
    "Legge patrimonio netto, conti, investimenti, spese e budget.",
  "Render PR diffs as review canvases grouped by importance.":
    "Mostra le differenze delle PR come tele di revisione raggruppate per importanza.",
  "Render documentation as a navigable canvas.":
    "Mostra la documentazione come una tela navigabile.",
  "Research keywords, backlinks, rankings, and site health.":
    "Ricerca parole chiave, backlink, posizionamenti e stato di salute del sito.",
  "Research keywords, backlinks, traffic, and competitors.":
    "Ricerca parole chiave, backlink, traffico e concorrenti.",
  "Research private companies, deals, investors, and funds.":
    "Ricerca aziende private, operazioni, investitori e fondi.",
  "Review positions, balances, P&L, and draft trade instructions.":
    "Esamina posizioni, saldi, profitti e perdite, e prepara istruzioni di negoziazione.",
  "Run your beehiiv newsletter from chat: draft and edit posts, organize subscribers with tags, custom fields, and segments, build automations, and review publication, post, and website performance.":
    "Gestisce la newsletter beehiiv dalla chat: scrive e modifica i post, organizza gli iscritti con etichette, campi personalizzati e segmenti, crea automazioni e controlla i risultati di pubblicazione, post e sito.",
  "Search and book hotels, shorten or cancel stays, and check support cases in Engine.":
    "Cerca e prenota hotel, accorcia o annulla soggiorni e controlla le richieste di assistenza in Engine.",
  "Search and update CRM records, lists, notes, and tasks.":
    "Cerca e aggiorna record, elenchi, note e attività del CRM.",
  "Search and update leads, contacts, opportunities, tasks, and conversations in Close.":
    "Cerca e aggiorna contatti commerciali, contatti, opportunità, attività e conversazioni in Close.",
  "Search candidates, jobs, and applications, and review scorecards in Greenhouse Recruiting.":
    "Cerca candidati, posizioni aperte e candidature, ed esamina le schede di valutazione in Greenhouse Recruiting.",
  "Search candidates, move pipelines, and manage HR records.":
    "Cerca candidati, sposta le fasi della selezione e gestisce i dati del personale.",
  "Search candidates, prep interviews, and manage pipeline tasks.":
    "Cerca candidati, prepara colloqui e gestisce le attività della selezione.",
  "Search company knowledge and draft verified answers.":
    "Cerca la conoscenza aziendale e scrive risposte verificate.",
  "Search conversations, contacts, and Help Center articles.":
    "Cerca conversazioni, contatti e articoli del Centro assistenza.",
  "Search conversations, draft and send replies, and manage tags, tasks, and inboxes.":
    "Cerca conversazioni, scrive e invia risposte, e gestisce etichette, attività e caselle.",
  "Search docs, read pages, and update tables.":
    "Cerca documenti, legge pagine e aggiorna tabelle.",
  "Search events and schedule meetings.": "Cerca eventi e fissa riunioni.",
  "Search highlights and Reader documents, save articles.":
    "Cerca evidenziazioni e documenti di Reader, salva articoli.",
  "Search media and social mentions and pull analytics.":
    "Cerca menzioni su media e social ed estrae analisi.",
  "Search meeting history and pull full transcripts.":
    "Cerca nello storico delle riunioni ed estrae le trascrizioni complete.",
  "Search meeting transcripts, summaries, and action items.":
    "Cerca trascrizioni, riassunti e azioni da fare delle riunioni.",
  "Search meetings and pull transcripts and summaries.":
    "Cerca riunioni ed estrae trascrizioni e riassunti.",
  "Search meetings, transcripts, action items, and emails.":
    "Cerca riunioni, trascrizioni, azioni da fare ed email.",
  "Search people and companies, enrich leads, run sequences.":
    "Cerca persone e aziende, arricchisce i contatti commerciali, esegue sequenze.",
  "Search sequences, prospects, and Kaia meetings.":
    "Cerca sequenze, potenziali clienti e riunioni di Kaia.",
  "Search talent, post jobs, and manage contracts.":
    "Cerca professionisti, pubblica offerte di lavoro e gestisce contratti.",
  "Search, create, and update CRM contacts, companies, and custom objects, run saved views, manage lists, notes, and tasks, and ask the Item assistant about your customer data.":
    "Cerca, crea e aggiorna contatti, aziende e oggetti personalizzati del CRM, esegue viste salvate, gestisce elenchi, note e attività, e interroga l'assistente di Item sui dati dei clienti.",
  "Search, create, and update Feishu docs, and read Feishu messages and groups.":
    "Cerca, crea e aggiorna documenti Feishu e legge messaggi e gruppi Feishu.",
  "Search, create, and update Lark Suite docs, and read Lark messages and groups.":
    "Cerca, crea e aggiorna documenti Lark Suite e legge messaggi e gruppi Lark.",
  "Search, create, and update documents and daily notes.":
    "Cerca, crea e aggiorna documenti e note quotidiane.",
  "Search, read, draft, and manage email.": "Cerca, legge, scrive bozze e gestisce le email.",
  "Sentry error monitoring integration. Access error reports, analyze stack traces, search issues by fingerprint, and debug production errors directly from your development environment.":
    "Integrazione con il monitoraggio degli errori di Sentry. Consulta i rapporti sugli errori, analizza le tracce dello stack, cerca i problemi per impronta e corregge gli errori di produzione direttamente dall'ambiente di sviluppo.",
  "Skill mapping, practice plans, and learning retrospectives.":
    "Mappa delle competenze, piani di esercizio e riflessioni sull'apprendimento.",
  "Skills for building on the Cursor Origin API. Fetch the live spec first, then follow the Origin rules for credentials, scopes, webhooks, paging, and errors. Includes a skill that plans the port of an existing GitHub App.":
    "Competenze per costruire sull'API Origin di Cursor. Prima scarica la specifica aggiornata, poi segue le regole di Origin per credenziali, permessi, webhook, paginazione ed errori. Comprende una competenza che pianifica il passaggio di una GitHub App esistente.",
  "Skills for the Cloudflare developer platform: Workers, Durable Objects, Agents SDK, MCP servers, Wrangler CLI, and web performance.":
    "Competenze per la piattaforma di sviluppo Cloudflare: Workers, Durable Objects, Agents SDK, server MCP, CLI Wrangler e prestazioni web.",
  "Skills for the Netlify platform: serverless and edge functions, Blobs storage, managed Postgres, Image CDN, forms, identity, caching, AI Gateway, framework adapters, and the Netlify CLI and deploys.":
    "Competenze per la piattaforma Netlify: funzioni serverless ed edge, archiviazione Blobs, Postgres gestito, Image CDN, moduli, identità, cache, AI Gateway, adattatori per i framework, CLI di Netlify e pubblicazioni.",
  "Stripe development plugin for Grok Build: best practices, API/SDK upgrade guidance, and the Stripe MCP server.":
    "Plugin di sviluppo Stripe per Grok Build: buone pratiche, guida all'aggiornamento di API e SDK, e il server MCP di Stripe.",
  "Thermo-nuclear branch review: deep security/correctness audits, harsh code-quality rubrics, parallel subagents, thermos orchestration, and optional merge-ready PR flows.":
    "Revisione termonucleare dei rami: verifiche approfondite di sicurezza e correttezza, criteri severi sulla qualità del codice, sottoagenti in parallelo, orchestrazione thermos e, se vuoi, flussi di PR pronte da unire.",
  "Track AI visibility, sentiment, and citations.":
    "Segue visibilità nelle IA, sentiment e citazioni.",
  "Turn any website into clean, LLM-ready markdown or structured data. Search, scrape, map, crawl, and extract live web data via the bundled hosted Firecrawl MCP server — keyless on eligible networks (1,000 free credits/month, no signup), with an optional free API key for more usage. Automatic JS rendering, anti-bot handling, and proxy rotation; CLI skills available as a fallback.":
    "Trasforma qualsiasi sito in markdown pulito, pronto per un modello linguistico, o in dati strutturati. Cerca, estrae, mappa, esplora ed estrae dati web dal vivo con il server MCP ospitato di Firecrawl incluso: senza chiave sulle reti ammesse (1.000 crediti gratuiti al mese, senza iscrizione), con una chiave API gratuita facoltativa per un uso maggiore. Esecuzione automatica di JavaScript, gestione delle protezioni anti-bot e rotazione dei proxy; competenze CLI disponibili come alternativa.",
  "Unity's official plugin for coding agents. Skills for Unity 6 game development: UI Toolkit and uGUI, 2D sprites and tilemaps, URP rendering and Shader Graph, audio, localization, in-app purchases, LevelPlay ads, multiplayer, and driving a running Unity Editor through the Unity CLI.":
    "Plugin ufficiale di Unity per gli agenti di programmazione. Competenze per lo sviluppo di giochi con Unity 6: UI Toolkit e uGUI, sprite e tilemap 2D, rendering URP e Shader Graph, audio, localizzazione, acquisti in app, annunci LevelPlay, multigiocatore, e guida di un Unity Editor in esecuzione tramite la CLI di Unity.",
  "Use your X Money Card, send money to users on X, manage your finances, view your balance and browse through your transaction history.":
    "Usa la tua X Money Card, invia denaro agli utenti di X, gestisce le tue finanze, mostra il saldo e scorre lo storico delle transazioni.",
  "View accounts, positions, orders, watchlists, and market data.":
    "Mostra conti, posizioni, ordini, liste di osservazione e dati di mercato.",
  "View portfolios, positions, orders, watchlists, and market data, and trade in a Robinhood Agentic account.":
    "Mostra portafogli, posizioni, ordini, liste di osservazione e dati di mercato, e negozia in un conto Robinhood Agentic.",
  "View your eToro portfolio, balances, positions, and watchlists, research instruments and traders, and prepare and place trades.":
    "Mostra portafoglio, saldi, posizioni e liste di osservazione eToro, ricerca strumenti e trader, e prepara ed esegue operazioni.",
  "Web search, content extraction, and goal-driven browser automation via TinyFish's hosted MCP server. Search and fetch pages for free, then drive real multi-step workflows on live sites — including authenticated ones, using saved Browser Context Profiles and password-manager credentials. Sign in with your TinyFish account on first connection; no API key needed.":
    "Ricerca web, estrazione di contenuti e automazione del browser guidata da obiettivi tramite il server MCP ospitato da TinyFish. Cerca e scarica pagine gratis, poi esegue veri flussi in più passi su siti reali, anche con accesso, usando i Browser Context Profiles salvati e le credenziali del gestore delle password. Si accede con l'account TinyFish alla prima connessione; non serve una chiave API.",
  "Web search, content extraction, website crawling, URL discovery, and deep research via Tavily's hosted MCP server and official skills. Connect with OAuth to access current, source-grounded web information directly from Grok Build.":
    "Ricerca web, estrazione di contenuti, esplorazione di siti, scoperta di URL e ricerca approfondita con il server MCP ospitato di Tavily e le competenze ufficiali. Ci si collega con OAuth per avere informazioni web aggiornate e con le fonti direttamente da Grok Build.",
  "Work with PostHog from chat: query product analytics and run SQL, manage feature flags and experiments, triage error tracking issues, and review session replays, surveys, and dashboards (URL-only connector to PostHog's hosted MCP server).":
    "Lavora con PostHog dalla chat: interroga le analisi di prodotto ed esegue SQL, gestisce feature flag ed esperimenti, smista i problemi del monitoraggio errori, ed esamina registrazioni delle sessioni, sondaggi e dashboard (collegamento solo tramite URL al server MCP ospitato da PostHog).",
  "Work with contacts, conversations, opportunities, calendars, and payments.":
    "Lavora con contatti, conversazioni, opportunità, calendari e pagamenti.",
  "Work with invoices, orders, refunds, subscriptions, disputes, and transactions in PayPal.":
    "Lavora con fatture, ordini, rimborsi, abbonamenti, contestazioni e transazioni in PayPal.",
  "Work with payments, orders, catalog, customers, and invoices.":
    "Lavora con pagamenti, ordini, catalogo, clienti e fatture.",
  "Work with payroll, employees, contractors, time off, and reports.":
    "Lavora con buste paga, dipendenti, collaboratori, ferie e rapporti.",
  "Work with your Plaud recordings: list and search meetings and voice notes, read full transcripts with speaker labels, and pull AI summaries, action items, and key topics into your workflow.":
    "Lavora con le registrazioni Plaud: elenca e cerca riunioni e note vocali, legge le trascrizioni complete con i nomi di chi parla, e porta nel tuo lavoro riassunti, azioni da fare e argomenti principali creati con l'IA.",
  "pstack (poteto-mode): rigorous agent playbooks and principles for writing less, higher-quality code. Investigation, design, review, verification, and parallel subagent workflows.":
    "pstack (poteto-mode): procedure e principi rigorosi per agenti, per scrivere meno codice e di qualità più alta. Flussi di indagine, disegno, revisione, verifica e sottoagenti in parallelo.",
};

/** The description in the reader's language when Koala has it; otherwise as it came. */
export function koalaCatalogDescription<T extends string | null | undefined>(
  description: T,
  locale: string,
): T | string {
  if (!description || !locale.toLowerCase().startsWith("it")) return description;
  return IT[description.trim()] ?? description;
}

/** The English texts Koala translates, for its tests. */
export const KOALA_CATALOG_TRANSLATED: readonly string[] = Object.keys(IT);

/** The same, with the reader's language from the app. */
export function useKoalaCatalogDescription() {
  // The hook keeps the component following a change of language; the locale is Lingui's own.
  const { i18n } = useLingui();
  const locale = i18n?.locale ?? activeI18n.locale ?? "en";
  return <T extends string | null | undefined>(description: T) =>
    koalaCatalogDescription(description, locale);
}
