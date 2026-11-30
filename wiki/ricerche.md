---
title: Ricerche
description: Novità verificate per Koala, una sezione al giorno, la più recente in cima. Ogni voce propone, non decide.
tags:
  - ricerche
---
# Ricerche

Scritte ogni mattina dall'automazione `koala-ricerche` seguendo la procedura «Ricerche quotidiane di un progetto» della skill Director (`references/ricerche-progetto.md`). Le ricerche propongono soltanto: niente qui è deciso.

## 30/11/2026

**Per l'owner**

**Riepilogo:**

- Il programma da cui nasce Koala ha aperto una seconda porta per altri programmi. Ora un assistente esterno si collega agli agenti con un semplice «Consenti» nel browser, senza la chiave del 27/11. Nessun cliente ne ha bisogno oggi. Va tenuta chiusa come l'altra porta.
- Calcolo protetto: per la prima volta un fornitore supera il controllo completo del sito indipendente che li segue. È Tinfoil, con 9 percorsi verificati fino in fondo. Privatemode, quello con i server in Europa, ne ha ancora zero. Per i dati dei clienti oggi c'è una prova controllabile solo fuori dall'Europa, e va confermata da noi.
- Nuovo riconoscitore gratuito dei dati personali, piccolo e con l'italiano dichiarato. Entra fra quelli da provare.
- Il programma da cui nasce Koala prova un'app nuova per Mac, iPhone e web. È ancora una prova: Koala non la usa, ma la seguiamo.
- Nessuna novità di questa settimana su prezzi, condizioni degli abbonamenti, regole europee e italiane, regole di avvocati e commercialisti, sicurezza dei programmi.

**Domande:**

1. Le porte che permettono ad altri programmi di dare lavoro agli agenti Koala restano chiuse per i clienti finché non servono a Koala Code? Oggi le porte sono due: con una chiave e con un «Consenti» nel browser. Sì o no. **Consiglio: sì**: aprono un accesso da fuori e oggi nessun cliente ne ha bisogno. È la domanda del 27/11, allargata alla porta nuova.

**Voci**

1. **Rakazo: i client MCP entrano con un «Consenti» nel browser, senza chiave**
   - **Che cosa:** la PR #7104, unita il 29/11 e non ancora in una versione, aggiunge l'accesso OAuth con PKCE e la registrazione dinamica dei client. Compare la schermata «Allow {client} to list your bots, send them messages, and read your tasks?». In «MCP clients» delle impostazioni c'è «Disconnect». I token durano cinque minuti. La PR dice: «Bot and Space authorization still runs through the existing procedures». Ci sono nuove tabelle per client, concessioni, consensi e chiavi di firma. better-auth passa a 1.7.28 e arriva `@better-auth/cimd`.
   - **Perché conta:** è la seconda porta da fuori, accanto alle chiavi del 26/11 (voce del 27/11, punto 2). Il ramo del fork (`a0d7b632f`) non ha ancora `apps/api/src/bot-access/`. Le chiavi esistono solo nella corsa 12 (`b4325efbb`), ferma (verificato con git). La nuova porta arriverà con la prossima unione. Il controllo passa dalle procedure dei bot e degli spazi. Va quindi verificato che quelle procedure applichino la visibilità Koala (`koala_access_visibility`). Una persona non deve dare a un client esterno i bot che non vede.
   - **Proposta:** alla prossima unione, tenere spenti la rotta MCP e il consenso per i clienti, come le chiavi, finché l'owner non decide. Aggiungere una prova PostgreSQL: un client approvato da una persona con il ruolo ristretto di Koala elenca solo i bot che quella persona vede. Un messaggio a una chat Riservata viene rifiutato.
   - **Fonte:** [Rakazo #7104](https://github.com/elie222/rakazo/pull/7104), unita il 29/11/2026.

2. **Calcolo protetto: Tinfoil ha 9 percorsi verificati da capo a fondo, Privatemode ancora zero**
   - **Che cosa:** il sito `confidentialinference.net` (controllo del 30/11, 06:02 UTC) conta 91 controlli. 81 hanno l'hardware verificato, 9 sono verificati da capo a fondo, nessun errore esplicito. Il 29/11 i verificati da capo a fondo erano 0 su 86. I 9 sono tutti di Tinfoil, su AMD SEV-SNP con «Attested E2EE». Fra i modelli ci sono DeepSeek V4.1 Flash, GLM 5.3, GPT OSS 120B, Kimi K3.1 Pro, Llama 3.3 70B e il router. Privatemode (controllo del 29/11, 22:00 UTC) ha l'hardware verificato in 13 casi su 13. Ha però 0 percorsi verificati da capo a fondo, con «TEE-only Gateway» e «Workload identity not proven». Il gestore del sito non è verificato e la fonte non è ufficiale.
   - **Perché conta:** il criterio proposto il 29/11 chiede l'hardware verificato e il canale cifrato fino all'ambiente protetto. Oggi solo Tinfoil lo passa, e solo secondo questo sito. Dove girano i server di Tinfoil e quale accordo sui dati valga per l'Europa non l'ho verificato. L'ultima notizia ufficiale di Tinfoil è «Tinfoil Bunkers» del 19/11.
   - **Proposta:** chiedere alla chat del Koala Gateway una prova di sola lettura. Il nostro programma verifica l'attestazione di Tinfoil con il loro strumento pubblico, senza dati dei clienti. Sui documenti ufficiali va letto anche dove girano i server e che accordo sui dati offrono. Il fornitore non si adotta.
   - **Fonte:** [Confidential Inference, Tinfoil](https://confidentialinference.net/attestation/tinfoil) e [Privatemode](https://confidentialinference.net/attestation/privatemode), controlli del 29–30/11/2026, fonte non ufficiale.

3. **Dati personali: `Jwuthrich/piily-small`, italiano dichiarato, Apache-2.0, 73 MB**
   - **Che cosa:** il modello ha circa 0,1 miliardi di parametri e parte da `jhu-clsp/mmBERT-small`. Ha licenza Apache-2.0. La scheda dice: «6 languages: English, French, Spanish, German, Italian, Portuguese». La versione ONNX int8 pesa 72,9 MB, con F1 94,7. La versione completa pesa 478,7 MB, con F1 95,4 (precisione 94,9, richiamo 96,0). La scheda avverte che l'insieme di prova è generato da un'IA. Nessun numero solo per l'italiano. Il primo commit è del 29/11.
   - **Perché conta:** è il più piccolo dei candidati con l'italiano dichiarato. La versione int8 gira anche sul telefono o nel browser, come `Project-Bastion/multilingual-pii-detector`. I numeri valgono poco finché non lo proviamo su testi veri.
   - **Proposta:** aggiungerlo alla stessa prova su documenti inventati in italiano, accanto a `openai/privacy-filter`, `Project-Bastion/multilingual-pii-detector` e `coo-quack/mmBERT-pii-sentinel`. La misura resta la stessa: la quota di documenti con almeno un dato scoperto. Solo misura.
   - **Fonte:** [scheda del modello](https://huggingface.co/Jwuthrich/piily-small), primo commit del 29/11/2026.

4. **Rakazo prova un'app nativa nuova, «Exact», per Mac, iPhone e web**
   - **Che cosa:** la PR #7107 (29/11) aggiunge `apps/exact`, un client alpha per macOS, iOS e web. Con il client si entra, si cambia spazio, si creano bot e si chatta. Si vedono anche domande, approvazioni, file e tabelle. Si costruisce da una copia separata di Exact, «pre-1.0», e usa la stessa API. La PR #7128 (29/11) prepara il pacchetto firmato «Rakazo Rust» per Mac, con Rakazo Cloud come server predefinito.
   - **Perché conta:** l'unione notturna porterà nel fork una cartella `apps/exact` senza i testi italiani, i livelli di riservatezza e gli agganci di Koala. Se un giorno sostituisce l'app di oggi, cambia la strada del telefono e del Mac di Koala. Il server predefinito è Rakazo Cloud: una build Koala non deve mai partire puntando lì.
   - **Proposta:** solo da sapere per ora. Alla prossima unione, lasciare `apps/exact` e il flusso `release-exact.yml` fuori dalle build e dai rilasci di Koala.
   - **Fonti:** [Rakazo #7107](https://github.com/elie222/rakazo/pull/7107), [#7128](https://github.com/elie222/rakazo/pull/7128), unite il 29/11/2026.

**Altro visto:**

- **Rakazo #7093** (30/11): un bot si importa dal file di esportazione di Rakazo, con istruzioni, avatar e memoria. Le routine arrivano in pausa, i file dello spazio di lavoro e la cronologia delle chat no. Può servire per spostare i bot fra spazi o server Koala. Alla prossima unione va controllato che l'importazione rispetti i livelli di riservatezza.
- **Rakazo, altre unite il 29–30/11:** #7103 (la pagina-app resta visibile quando la sua domanda viene rifiutata, seguito di `askBot`); #7133, #7171, #7189 (domande e risposte nei gruppi); #7123 (le importazioni di agenti restano nello spazio della scheda); #7195 (allegati EPUB). Nessuna versione dopo v0.16.0.
- **OpenRouter** (26/11): «Token use on OpenRouter is up 44x in 2026 while price per token fell 83%».
- **Listini senza data:** DeepInfra mostra sconti senza scadenza su DeepSeek V4.1 Flash (0,14 $ in entrata e 0,42 $ in uscita per milione, -30%) e GLM 5.3 (-38%). Together e Fireworks hanno DeepSeek V4.1 Flash a 0,30 / 1,20 $.
- **Privatemode**: nel registro delle versioni, senza data, la 1.65.0 cambia il proxy in modo incompatibile («The `--api-key` flag is required»). Conta solo se un giorno usiamo il loro proxy.
- **Claude** (24/11): il riepilogo mensile esce dalla beta e usa anche le sessioni di Claude Code e i lavori di Cowork.
- **Grok Bot**, da post di risposta dell'account `@grok` (27–29/11), non confermato: incluso negli abbonamenti X da Premium (30 $ al mese), con un pool settimanale condiviso, senza piano gratuito. Pagina ufficiale non letta (403).
- **Accesso con l'abbonamento**: nessuna funzione «Accedi con Claude» trovata. «Sign in with ChatGPT» per Go, Plus e Pro esiste dall'autunno, già oltre i 7 giorni.
- **Hugging Face**: `Horizon-Labs/multilingual-embedding-small` (141M, Apache-2.0, circa 90 lingue) è del 1/10 e non nomina l'italiano. `Horizon-Labs/pii-redactor-small` non nomina l'italiano.

Nelle fonti lette, nessuna novità della settimana non già scritta per:

- ChatGPT (ultima voce 23/11), Anthropic news (20/11), xAI API (ultima voce datata 19/11);
- Vercel (25/11; i controlli con esca e la scelta per paese del 23/11 sono già scritti il 24/11);
- Phala (rapporto del 23/11 già noto), NEAR AI (11/11), Tinfoil blog (19/11), Mistral (5/11), OVHcloud (20/11), Privatemode blog (6/10);
- EDPB (25/11; pseudonimizzazione senza testo nuovo), Ufficio IA (23/11, niente sull'AI Act), Garante (27/11, niente su IA o professionisti);
- condizioni degli abbonamenti: Anthropic (12/11), OpenAI (8/1);
- CNF (centenario, 26/11) e commercialisti (nessuna data recente);
- Electron (stabili del 24/11, alpha del 26/11), Expo (18/11), better-auth (1.7.29 e 1.8.0-beta.12 del 28/11, ultimo avviso 3/11);
- Ollama (0.40.20-rc0 del 28/11, niente sulle impronte).

**Non letto:**

- xAI news: accesso rifiutato (403).
- Scaleway news e blog: accesso rifiutato (403).
- Elenco dei post di Phala: pagina non trovata (404); letto il blog.
- Fast Company su «Claude for Small Business»: accesso rifiutato (403).
- Surplus: l'indirizzo `surplus.ai` porta a un'altra attività, quindi il marketplace non è stato trovato. The Grid: pagina aperta, senza date.
- Groq: listino senza prezzi per modello.
- Gazzetta Ufficiale, Normattiva e classifica MTEB: non aperte.
- X: letti `@xai`, `@grok`, `@AnthropicAI` e `@OpenAI` con Grok. Nessun post originale dal 27/11; `@grok` pubblica solo risposte.

## 29/11/2026

**Per l'owner**

**Riepilogo:**

- Da questa settimana Claude trasforma le pagine che crea in app per il computer, con una finestra e un'icona loro. Il programma da cui nasce Koala ha già pronta la stessa cosa. Koala può offrirla presto, dopo il controllo di sicurezza proposto ieri.
- Il programma da cui nasce Koala ora aspetta la fine dei lavori degli agenti in un modo che pesa molto meno sul server. Alla prossima unione va controllato con le regole di accesso di Koala, perché un agente non resti fermo mezzo minuto senza motivo.
- Un sito indipendente controlla i fornitori di calcolo protetto. Dice che oggi nessuno degli 86 percorsi che segue è verificato da capo a fondo. Nemmeno Privatemode, che ha i server in Europa, è verificato. Per i dati dei clienti la parola «protetto» non basta: serve una prova che possiamo controllare noi.
- Nessuna novità di questa settimana su prezzi, condizioni degli abbonamenti, regole europee e italiane, regole di avvocati e commercialisti, sicurezza dei programmi. Niente di nuovo sui riconoscitori dei dati personali e sui modelli che girano sul Mac.

**Domande:**

1. Le pagine fatte dagli agenti Koala diventano una priorità, cioè si potranno installare come app sul computer dei clienti, come fa Claude da questa settimana? Si accendono solo dopo il controllo di sicurezza già proposto. Sì o no. **Consiglio: sì**: Claude lo offre già ai suoi abbonati e la base è già pronta nel programma da cui nasce Koala, quindi costa poco.

**Voci**

1. **Claude: le pagine diventano app sul computer e i file passano alle app collegate**
   - **Che cosa:** dal 24/11, in beta, una pagina che Claude crea si installa come app su Mac e Windows, con finestra e icona sue, e «can even interact with the operating system». Lo stesso giorno, in beta e a poco a poco, Claude manda file alle app collegate e salva i file che loro offrono. È disponibile per Pro, Max e Ultra, e per Team ed Enterprise quando il titolare lo accende.
   - **Perché conta:** è la stessa strada delle PR Rakazo #6951, #6952 e #6955 (pagine installate come app), scritte il 28/11 e non ancora nel fork. Claude la porta per primo agli abbonati, anche agli uffici. Ieri la proposta era tenere `askBot` e le app installate spenti fino alla prova sugli agganci Koala in `sendAsUser`.
   - **Proposta:** quando quella prova passa, mettere «pagina come app» fra le funzioni da mostrare nella chat prodotto con Jack. Il punto di vendita è lo stesso di Claude, con in più i livelli di riservatezza di Koala.
   - **Fonte:** [note di versione di Claude](https://support.claude.com/en/articles/12138966-release-notes), 24/11/2026.

2. **Rakazo: i lavori aspettano un segnale del database invece di chiedere ogni secondo; immagine del computer su Debian 13**
   - **Che cosa:** la PR #6997, unita il 28/11 e non ancora in una versione, aggiunge la migrazione `20270105140000_lease_change_signals`. Contiene trigger su `runs`, `computer_execution_leases` e sui computer, che mandano un segnale sul canale `rakazo_events`. Un turno in corso non rilegge più la sua corsa ogni secondo. Una corsa che aspetta il computer del suo bot guarda di nuovo al segnale. Senza segnale riprova dopo 30 secondi, prima erano 5. La PR dice che prima erano «millions of queries a day». La PR #7003 (28/11) porta l'immagine del computer da Debian 12 a Debian 13. Cambia anche il testo delle istruzioni di ogni corsa (`run-instructions.prompt.ts`), che ora nomina trixie.
   - **Perché conta:** la funzione `signal_run_lease_change()` legge `bots."computerId"` con i permessi di chi modifica la corsa. Nel fork `bots` ha la regola di visibilità `koala_access_visibility` (migrazione `29990110000000_koala_access_manager_writes`, verificato nel ramo). Se la modifica arriva da una sessione che non vede il bot, il segnale del computer non parte. Le altre corse di quel bot aspettano allora fino a 30 secondi. Il fork usa già lo stesso canale per i suoi segnali (`29990109020000_koala_access_realtime`), quindi l'unione non va in conflitto lì. Il cambio di testo delle istruzioni cambia l'impronta `promptVersion()`.
   - **Proposta:** alla prossima unione, aggiungere una prova PostgreSQL con il ruolo ristretto di Koala. Una persona ferma una corsa che usa il computer: la corsa successiva dello stesso bot deve partire in pochi secondi, non in 30. Usare la differenza del testo di sistema (proposta del 26/11) per confermare che cambia solo il nome della distribuzione.
   - **Fonti:** [Rakazo #6997](https://github.com/elie222/rakazo/pull/6997), [#7003](https://github.com/elie222/rakazo/pull/7003), unite il 28/11/2026.

3. **Calcolo protetto: un sito indipendente non trova nessun percorso verificato da capo a fondo**
   - **Che cosa:** il sito `confidentialinference.net`, osservazione del 29/11 alle 01:00 UTC, controlla 86 percorsi di fornitori con ambiente protetto. Risultati: 76 hanno l'hardware verificato, 0 sono verificati da capo a fondo, 3 hanno errori espliciti. Per Privatemode il sito riporta: hardware verificato in 13 casi su 13; gestore dichiarato Edgeless Systems; piattaforma Contrast verificata; server dichiarato Scaleway. Per Privatemode scrive anche «Model runs in TEE but gateway sees plaintext prompts». Il gestore del sito non è verificato e la fonte non è ufficiale.
   - **Perché conta:** il 27/11 la regia ha chiesto, per i dati dei clienti, un'attestazione che un nostro programma possa controllare. Il 28/11 è emerso che la promessa di zero conservazione non basta. Il sito dice che anche l'hardware verificato non basta, se il passaggio prima del modello vede il testo. Per Privatemode il «gateway» potrebbe essere il loro proxy, che il cliente fa girare da sé: va chiarito sui documenti di Privatemode.
   - **Proposta:** nei criteri dei fornitori del Koala Gateway, per Privato e Riservato chiedere l'hardware verificato e anche il canale cifrato fino all'ambiente protetto. Controllarli con un nostro programma, non con il sito. Chiedere a Privatemode, sui loro documenti, dove finisce la cifratura se il proxy gira sul nostro server.
   - **Fonte:** [Confidential Inference, Attestation](https://confidentialinference.net/attestation), osservazione del 29/11/2026, fonte non ufficiale.

**Altro visto:**

- **Grok Bot**, da fonti secondarie e non confermato su x.ai (accesso rifiutato): una versione 1.3.0 verso il 27/11 con bot di Slack, impostazione automatica dei team e acquisti, e controlli per prendere e restituire il computer del bot.
- **Phala e Lebrel** (27/11): DeepSeek «uncensored» su hardware protetto di Phala, con una sola API. È un post su X, non confermato.
- **Gemini 4 Argon** e forse Carbon raddoppiano il prezzo per le API dal 1/12. Lo dicono solo fonti secondarie. Koala non usa Gemini.
- **better-auth 1.7.29** (28/11), senza avvisi di sicurezza. Se un hook blocca il salvataggio, non manda più codici e link che non funzionerebbero. Non mette più i token di sessione nei registri quando la memoria secondaria sbaglia. Koala chiama `createVerificationValue` senza leggere il risultato, ma non ha hook sulle verifiche (verificato nel ramo). Si prende al prossimo giro delle librerie, il fork è a 1.7.26.
- **Ollama 0.40.19** (26/11) e 0.40.20-rc0 (28/11): niente sulle impronte.
- **Hugging Face**, nuovi modelli per i dati personali del 27–28/11 (`ChadTollison/pii-distilbert-v5`, `sakan68140010/PIIRedact-XLMR-both`): senza scheda utile e senza italiano dichiarato.
- **Garante**, notizie del 27/11: niente su IA o professionisti.
- **Expo**, modelli 58.0.36 (26/11): nessuna falla.
- **Electron**: nessuna versione dopo il 26/11.

Nelle fonti lette, nessuna novità della settimana non già scritta per:

- ChatGPT (ultima voce 23/11);
- Anthropic news;
- xAI API (24/11, senza voci nuove);
- OpenRouter (26/11);
- Vercel (25/11);
- EDPB (25/11);
- Ufficio IA (25/11);
- condizioni degli abbonamenti (Anthropic 12/11);
- CNF (centenario) e commercialisti;
- Tinfoil (19/11), NEAR AI (11/11), Mistral (5/11), Privatemode blog (6/10);
- listini di DeepInfra, Together, Fireworks e Groq (senza data);
- Rakazo: nessuna versione dopo v0.16.0.

**Non letto:**

- X: Grok non disponibile, accesso scaduto. Nessun post letto.
- xAI news e registro di Grok Bot: accesso rifiutato (403).
- Scaleway news: accesso rifiutato (403).
- Elenco dei post di Phala: pagina non trovata (404).
- OVHcloud, Surplus, The Grid: pagine aperte, senza date leggibili.
- Gazzetta Ufficiale, Normattiva e classifica MTEB: non aperte.

## 28/11/2026

**Per l'owner**

**Riepilogo:**

- Questa settimana diversi fornitori che vendono l'uso dei modelli hanno ammesso che i testi dei loro clienti sono usciti. Alcuni li tenevano anche quando promettevano di non conservarli. Per Koala la promessa di un rivenditore non basta. Per i dati dei clienti servono contratti diretti con chi fa girare il modello.
- Fra i colpiti c'è Phala, il fornitore che sta dietro la proposta Orbio vista ieri. Il consiglio di ieri resta: Orbio solo per le prove con dati inventati.
- Il programma da cui nasce Koala ora permette a una pagina fatta da un agente di fare domande a quell'agente da sola. Prima di accenderla in Koala va controllato che rispetti le stesse regole dei messaggi scritti a mano.
- Un nuovo programma gratuito riconosce i dati personali anche in italiano. Entra fra quelli da provare.
- Nessuna novità di questa settimana su concorrenti, condizioni degli abbonamenti, prezzi, regole di avvocati e commercialisti.

**Domande:**

1. Per i dati dei clienti (livelli Privato e Riservato), Koala usa solo fornitori con un contratto diretto e server in Europa, anche se costano di più dei rivenditori? Sì o no. **Consiglio: sì**, perché questa settimana la promessa di non conservare i testi è stata violata più volte, proprio passando dai rivenditori.

**Voci**

1. **Fornitori di inferenza: prompt usciti anche con la promessa di non conservarli**
   - **Che cosa:** il 22/11 OpenRouter ha tolto 3 fornitori, ha tolto la qualifica «zero conservazione» a 125 endpoint e ha avvisato i clienti, dopo una ricerca di Dragos. Dragos ha mandato circa 2 milioni di richieste con credenziali esca fra luglio e novembre (19/11). Ha trovato dati rubati da tre fornitori, anche su richieste segnate «zero conservazione». Dragos conclude che quel marchio vincola solo il primo passaggio. Negli stessi giorni sono usciti gli avvisi di altri fornitori:
     - Together (21/11): campioni di prompt di giugno e luglio usciti da una credenziale pubblicata da un agente.
     - GMI Cloud (24/11): violato il sistema dei registri, prompt dal 18/10 al 18/11 da considerare esposti.
     - MiniMax (24/11): i suoi programmi aprivano i link trovati nelle richieste inoltrate da OpenRouter.
     - NEAR AI (rapporto aggiornato il 25/11): una falla di SGLang ha lasciato vedere le richieste in lavorazione, anche in modalità confidenziale.
     - Phala (10/11): richieste a DeepSeek V4 Flash arrivate da OpenRouter fra il 21/10 e l'8/11 da considerare esposte.
   - **Perché conta:** il progetto Koala Gateway prevede l'acquisto a sconto con OpenRouter di riserva (`wiki/OVERVIEW.md`). La ricerca sullo stack del 25/11 chiede fornitori europei con la zero conservazione scritta nel contratto. Il gateway di oggi è senza OpenRouter: `KOALA_MODEL_PROVIDERS=openai-codex:oauth,anthropic:oauth,xai:oauth` (STATO). Orbio ha ora una documentazione (`orbio.so/docs`, senza data): DeepSeek gira su GPU prese in affitto da Phala, con attestazione Intel TDX e NVIDIA, nessuna regione dichiarata, nessun accordo sul trattamento dei dati per l'Europa.
   - **Proposta:** nei criteri dei fornitori del Koala Gateway, scrivere che il marchio «zero conservazione» di un marketplace non vale per Privato e Riservato. Per quei livelli servono un contratto diretto con chi fa girare il modello, un accordo sui dati valido in Europa e nessuna rivendita. OpenRouter e Orbio restano per Pubblico e per le prove con dati inventati (la chiave Orbio della fase B è già limitata a questo).
   - **Fonti:** [OpenRouter, Data Processing Incidents on Inference Providers](https://openrouter.ai/blog/announcements/data-processing-incidents-on-inference-providers/), 22/11/2026; [Dragos](https://www.dragos.com/blog/ai-supply-chain-security-canary-tokens), 19/11/2026; [Together](https://www.together.ai/blog/security-event-prompt-leakage-for-requests-in-june-and-july-of-2026), 21/11/2026; [GMI Cloud](https://www.gmicloud.ai/en/blog/security-incident-affecting-gmi-cloud-endpoints-on-openrouter), 24/11/2026; [MiniMax](https://www.minimax.io/blog/update-on-url-access-in-forwarded-api-requests-20261124), 24/11/2026 (data dal link); [NEAR AI](https://near.ai/blog/security-incident-report-sglang-vulnerability), aggiornato 25/11/2026; [Phala](https://phala.com/posts/phala-november-preliminary-incident-report), 10/11/2026; [Orbio docs](https://orbio.so/docs), senza data.

2. **Rakazo: una pagina chiede al bot e mostra la risposta; le pagine si installano come app**
   - **Che cosa:** il 27/11, sul ramo principale e non ancora in una versione, è stata unita la PR #6950. Una pagina fatta da un bot chiama `askBot("…")`. La domanda entra nella chat della pagina a nome di chi possiede la pagina, e la risposta torna nella pagina. Il nuovo RPC `pages.ask` usa lo stesso percorso del compositore: la chiusura di `threads.send` si sposta in `sendAsUser`. I limiti sono quattro: una domanda per clic, solo pagine proprie, l'abilità `askBot` letta dal codice della pagina, il consenso alla condivisione con l'IA. Lo stesso giorno sono state unite le PR #6951, #6952 e #6955: le pagine si installano come app dal browser, su Mac, Windows e Linux. In più, `notify` mostrerà avvisi di sistema.
   - **Perché conta:** nel fork le barriere Koala sull'invio (`koalaJohnnyFollowSend`, `koalaOfficinaMayWrite`, le chiamate a Johnny) stanno dentro la chiusura `send` di `apps/api/src/routes/threads.ts` (righe 157–190 a `a0d7b632f`). Spostarla in `sendAsUser` porta un conflitto alla prossima unione. Se gli agganci restano solo nella rotta, le domande delle pagine li salterebbero. Il fork classifica già `save_page` come bozza e le pagine nuove come private (`packages/adapters/src/koala-access-tool-policy.ts`). Le PR non sono ancora nel fork: l'ultima unione notturna è del 27/11, consegnata FERMO.
   - **Proposta:** alla prossima unione, portare gli agganci Koala dentro `sendAsUser`, non lasciarli nella rotta. Aggiungere una prova: una domanda da `pages.ask` su una chat Riservata o in sola lettura viene rifiutata come lo sarebbe dal compositore. Tenere `askBot` e le app installate spenti finché la prova non passa.
   - **Fonti:** [Rakazo #6950](https://github.com/elie222/rakazo/pull/6950), [#6951](https://github.com/elie222/rakazo/pull/6951), [#6952](https://github.com/elie222/rakazo/pull/6952), [#6955](https://github.com/elie222/rakazo/pull/6955), unite il 27/11/2026.

3. **Dati personali: `coo-quack/mmBERT-pii-sentinel`, con l'italiano, licenza MIT**
   - **Che cosa:** licenza MIT, circa 308 milioni di parametri, base `jhu-clsp/mmBERT-base`. Copre 8 lingue, fra cui l'italiano, e 21 tipi di dato, fra cui persona, email, telefono, documento, IBAN e conto, indirizzo, data di nascita. Numeri dichiarati su 320 documenti, 40 per lingua (richiamo e precisione): nomi 97,5 e 98,6%, telefoni 94,7 e 94,7%, email 83,3 e 76,9%, codici e conti 88,3 e 93,2%. Nessun numero solo per l'italiano.
   - **Perché conta:** è un candidato in più con licenza commerciale e con l'italiano. I numeri vengono da 40 documenti per lingua, quindi pesano poco.
   - **Proposta:** aggiungerlo alla prova su documenti inventati accanto a `openai/privacy-filter` e `Project-Bastion/multilingual-pii-detector`, con la stessa misura della quota di documenti con almeno un dato scoperto. Solo misura.
   - **Fonte:** [scheda del modello](https://huggingface.co/coo-quack/mmBERT-pii-sentinel). Data non scritta nella scheda: aggiornato circa il 27/11/2026 secondo l'elenco di Hugging Face.

**Altro visto:**

- **Correzione delle sezioni precedenti**, che dicevano «nessun decreto della legge 132/2025». Il D.Lgs. 7/10/2026 n. 179 adegua la legge italiana all'AI Act ed è in Gazzetta n. 234 dell'8/10, in vigore dal 23/10. Assegna i ruoli di autorità ad ACN e AgID, fissa le sanzioni e tratta la formazione sull'IA per le professioni (art. 47), secondo i riassunti. Prima c'è stato il D.Lgs. 9/9/2026 n. 160 sulla polizia e sulle responsabilità. Sono oltre i 7 giorni e li ho letti solo nei riassunti di Assolombarda, Certifico e diritto.it, non nel testo ufficiale. La chat del progetto può leggerli su [Normattiva](https://www.normattiva.it/eli/id/2026/09/15/26G00179/ORIGINAL) per gli obblighi degli studi.
- **Vercel Private Inference** (fonte ufficiale letta, 16/11, oltre i 7 giorni) risponde alla richiesta del 20/11. Non è un ambiente protetto di Vercel. Collega al Gateway un endpoint del cliente, HTTPS pubblico. Gira dove lo ospita il cliente. La zero conservazione la dichiara il cliente. I token non si pagano; si pagano 0,20 $ ogni 1.000 richieste se manca un modello di riserva.
- Rakazo #6974 (27/11): circa 140 MB in meno per processo API e 24–38 MB in meno di memoria a riposo, utile per il server di prova.
- Garante, newsletter n. 557 (27/11): niente su IA o professionisti.
- AI Office, richiesta di esperti per un workshop sui modelli a rischio sistemico (27/11).
- `knowledgator/EdgeCoder-Multilingual-61M` (circa 23/11): codificatore di base da addestrare, nessun numero in italiano.
- `newmean-ai/pii-small` (9,6M, Apache-2.0): l'italiano non è confermato.
- Electron 46.0.0-alpha.14 ed Expo 58.1.0, già scritti.

Nelle fonti lette, nessuna novità della settimana non già scritta per:

- concorrenti: ChatGPT (ultima voce 23/11), Anthropic news (20/11), xAI API (19/11);
- condizioni degli abbonamenti: Anthropic (12/11), OpenAI (8/1);
- prezzi: DeepInfra, Together, Fireworks e Groq (senza data);
- inferenza protetta e in Europa: Privatemode (6/10), Tinfoil (19/11), Mistral (5/11), OVHcloud (20/11), Surplus, The Grid;
- regole: EDPB (25/11, pseudonimizzazione ancora in bozza);
- deontologia: CNF (26/11), commercialisti;
- impronte locali: Ollama (16/11);
- Rakazo: nessuna versione dopo v0.16.0;
- sicurezza: better-auth (1.7.28, ultimo avviso 3/11), Electron (ultimo avviso 22/10), nessun avviso per Expo e Rakazo.

**Non letto:**

- X: Grok non era disponibile, accesso scaduto. Nessun post letto.
- xAI news e condizioni: accesso rifiutato (403).
- Scaleway: accesso rifiutato (403).
- Elenco dei post di Phala: pagina non trovata (404).
- Classifica MTEB: i dati non si caricano.
- Gazzetta Ufficiale: non consultata direttamente.
- Avvisi di Atlas Cloud, Novita, Prime Intellect e StreamLake: non aperti.

## 27/11/2026

**Per l'owner**

**Riepilogo:**

- Il programma da cui nasce Koala ieri ha aggiunto la condivisione per tutta l'azienda: un amministratore sceglie se un collegamento, uno strumento o una procedura vale «solo per me» o per tutti. È la stessa strada dei livelli di accesso che hai chiesto oggi: conviene costruirli sopra questa base, non accanto.
- L'aggiornamento preparato stanotte contiene già queste novità, spente. Si è fermato proprio sulle procedure condivise, perché in Koala ogni procedura oggi appartiene a un solo spazio. È la stessa domanda del tuo disegno a livelli: si risolvono insieme.
- Arriva anche una porta nuova: altri programmi e altri agenti possono dare lavoro agli agenti Koala con una chiave personale. È spenta finché qualcuno non crea la chiave.
- Nessuna novità di questa settimana su concorrenti, privacy, regole europee e italiane, regole di avvocati e commercialisti, condizioni degli abbonamenti, prezzi dei fornitori e calcolo protetto in Europa.
- Aggiunta della regia, 27/11 pomeriggio, su segnalazione dell'owner («Mi sembra una proposta meravigliosa per koala», riferita dalla chat Director): **Orbio Compute**, annunciato oggi su X da `@orbiodotso` come inferenza privata «sul proprio stack», con DeepSeek V4.1 Flash «Uncensored» in ambiente protetto. Il post non si è aperto (402); `orbio.so/compute` dà 404 e `docs.orbio.so` non esiste. Letti `orbio.so`, `orbio.so/privacy` e `orbio.so/terms`: i dati si trattano «in the United States and other countries», sede a Cheyenne (Wyoming), nessun accordo sul trattamento dei dati per l'Europa; la riservatezza di un percorso privato «depends on its provider's hardware and software, which we do not control» e come fornitori dell'inferenza privata sono nominati Phala e NEAR AI, non un loro stack (la pagina può non essere ancora aggiornata); nessun hardware, nessun indirizzo di attestazione verificabile da un programma nostro; nessun prezzo; pagamento con saldo prepagato (carta via Stripe, oppure crediti CREDIT e portafoglio); non conservano il testo di domande e risposte, solo i conteggi. NEAR AI pubblica già lo stesso modello in versione «abliterated», cioè con i filtri tolti, e dice che gira su infrastruttura di un partner. **Proposta:** non adottarlo per i dati dei clienti finché non ci sono server in Europa o un accordo sui dati valido in Europa, un'attestazione controllabile e prezzi in euro con fattura; resta adatto alle prove con dati inventati, dove già lo usiamo.

**Domande:**

1. La porta che permette ad altri programmi di dare lavoro agli agenti Koala resta chiusa per i clienti finché non serve a Koala Code? Sì o no. **Consiglio: sì**, perché apre un accesso da fuori e oggi nessun cliente ne ha bisogno.

**Voci**

1. **Rakazo condivide per organizzazione: è la base già pronta per i livelli di accesso**
   - **Che cosa:** sul ramo principale, il 26/11 (non ancora in una versione), titolari e amministratori scelgono «Available to: Just me» oppure l'organizzazione per servizi MCP, collegamenti alle app (anche più account della stessa app), competenze e plugin, modelli e accessi ai siti. Le voci condivise sono in sola lettura per i membri. Gli accessi ai siti si concedono a singoli agenti. Una competenza personale vale più di una condivisa con lo stesso nome. La PR dei servizi MCP dice che seguiranno altre parti con la stessa scelta.
   - **Perché conta:** è ciò che l'owner ha chiesto oggi: ambiti personale e comune, un amministratore che concede a persone e agenti. L'unione di stanotte (`matteoeusebi/auto-koala-aggiornamento-rakazo-run-12-20261127T0230`, `b4325efbb`) contiene già queste parti, spente, ed è consegnata FERMO. Le competenze dell'organizzazione hanno `spaceId` nullo, mentre `koala_procedure_versions` lo vuole `NOT NULL` (migrazione `29990122010000_koala_procedure_versions`, verificato nel ramo). Rakazo non ha però un livello «team» fra persona e organizzazione: il più vicino è lo spazio.
   - **Proposta:** scrivere la proposta del disegno a livelli partendo dai nomi e dalle tabelle dell'originale: «ufficio» uguale organizzazione, «team» uguale spazio. Usare la stessa proposta per sciogliere il FERMO: una procedura dell'ufficio ha la sua storia delle versioni e le sue approvazioni senza uno spazio. Così le prossime unioni restano piccole.
   - **Fonti:** [MCP per l'organizzazione #6827](https://github.com/elie222/rakazo/pull/6827), [collegamenti condivisi #6835](https://github.com/elie222/rakazo/pull/6835), [accessi ai siti e concessioni agli agenti #6854](https://github.com/elie222/rakazo/pull/6854), [competenze e plugin #6855](https://github.com/elie222/rakazo/pull/6855), [modelli dell'organizzazione #6856](https://github.com/elie222/rakazo/pull/6856), tutte unite il 26/11/2026.

2. **Rakazo: altri programmi e agenti guidano i bot con chiavi, server MCP e riga di comando**
   - **Che cosa:** unita il 26/11. Una persona crea una chiave nelle impostazioni, dopo aver confermato chi è. La chiave è salvata come impronta, si vede una volta sola e si revoca. Vale 60 richieste al minuto. Con la chiave si usano i bot come «modello» con le librerie di OpenAI. Si possono anche affidare lavori lunghi, con un avviso a un indirizzo esterno alla fine. Ci sono un server MCP e il comando `rakazo`. La chiave vede solo i bot che vede la sua persona.
   - **Perché conta:** è il ponte che servirebbe a Koala Code per parlare con gli agenti dell'ufficio. È anche un accesso nuovo da fuori, con risposte verso indirizzi esterni (migrazione `20270101100000_bot_access`). Nel rapporto di stanotte la funzione risulta spenta in partenza, senza chiavi create.
   - **Proposta:** tenerla spenta sul server di prova fino al sì dell'owner. Prima di accenderla, una prova che gli avvisi esterni non portino fuori testo dei documenti Riservati e che la chiave non superi le barriere Koala.
   - **Fonte:** [Rakazo #6707](https://github.com/elie222/rakazo/pull/6707), 26/11/2026.

**Altro visto:** OpenRouter, «Is Jevons Paradox holding?» (26/11, verificato): nel 2026 i token sono cresciuti 44 volte, il prezzo per token è sceso dell'83%, la spesa è cresciuta 7,6 volte ma rallenta da ottobre. Expo 58.1.0 (26/11, verificata): correzioni di `expo/fetch` sui corpi letti a metà; il fork è a 58.0.26; da prendere al prossimo giro delle librerie, nessuna falla dichiarata. Electron 46.0.0-alpha.14 (26/11, ramo di prova). Hindsight condiviso legge anche la memoria dello spazio (#6840, 26/11), spento in Koala. `LoyalAI/pii-30M-coreml-ane-v1.2` (24/11): dati personali sul Neural Engine del Mac in 33 MB, ma licenza non commerciale e senza numeri sull'italiano. Grecia, 100.000 € a Teleperformance (EDPB, 25/11). Su X, da post non confermati: `@SpaceXSI` rilancia Innovaccer con Grok Voice (25/11); OpenRouter, credito di 500 $ con Stripe Atlas e crediti per la gara Halo (25/11). Nelle fonti lette, nessuna novità della settimana non già scritta per ChatGPT (ultima voce 23/11), Claude (24/11), xAI (ultima nota API 19/11), better-auth (1.7.28), Electron 45 (45.5.0), avvisi di sicurezza (better-auth 3/11, Electron 22/10, Expo e Rakazo nessuno), EDPB sulla pseudonimizzazione, Ufficio IA e AI Act, Garante (ultima 24/11, già vista), Consiglio forense (centenario), commercialisti, condizioni degli abbonamenti (Anthropic 12/11), Vercel Private Inference, Mistral e altri fornitori protetti in Europa, Surplus e The Grid, Ollama (16/11), impronte locali (nessun modello nuovo utile).

**Non letto:** novità e condizioni di xAI (accesso rifiutato, 403); Gazzetta e Normattiva; classifica MTEB (aggiornata il 26/11, non aperta); listini di DeepInfra, Together, Fireworks e Groq scaricati ma senza data, quindi non confrontati; Privatemode, Tinfoil, NEAR AI, Scaleway e OVHcloud solo cercati sul web. Su X, `@xai` è `@SpaceXSI`; `@grok` solo risposte; `@OpenRouterAI` non esiste, letto `@OpenRouter`; `@AnthropicAI` e `@OpenAI` un post ciascuno il 25/11.

## 26/11/2026

**Per l'owner**

**Riepilogo:**

- Anthropic ha rifatto da capo il programma che risponde a tutti i suoi clienti, scritto quasi tutto dai suoi agenti. Il lavoro difficile non era scrivere, era controllare che il nuovo facesse le stesse cose del vecchio. Koala ha lo stesso problema ogni volta che prende un aggiornamento dall'originale: c'è un modo semplice per controllare meglio.
- Claude ora lavora nei programmi del computer anche per le aziende, e ChatGPT fa pagine condivise che si aggiornano da sole. I due concorrenti grandi si avvicinano a ciò che Koala vuole fare per gli uffici.
- Un riconoscitore nuovo dei dati personali, gratuito e anche in italiano, entra fra i candidati da provare. I numeri che dichiara sono probabilmente più alti del vero.
- Nessuna novità di questa settimana su privacy, regole europee e italiane, regole di avvocati e commercialisti, condizioni degli abbonamenti, prezzi dei fornitori. Nessuna versione nuova del programma da cui nasce Koala.

**Domande:** Nessuna domanda oggi.

**Che cosa serve da te:** niente. Le proposte qui sotto vanno alla chat del progetto.

**Voci**

1. **Anthropic porta l'API Messages da Python a Rust: il lavoro vero è verificare, non scrivere**
   - **Che cosa:** Claude ha scritto la prima versione in circa una settimana. A 98% di prove verdi, solo un quarto delle richieste vere dava lo stesso testo per il modello. Per verificare hanno confrontato vecchio e nuovo sul traffico vero, passo per passo (accetta, impostazioni, costruzione del testo), registrando solo dove e di quanto differivano, mai il testo dei clienti. Ogni differenza nuova va a un agente, che prova le ipotesi in un recinto e propone la correzione; un ingegnere la approva. Ogni correzione di un revisore diventa tre cose: una regola letta dai prossimi agenti, una ricerca dello stesso errore altrove, una prova. Esito dichiarato: circa il 70% di processore in meno per richiesta e il 20% di attesa in meno per la prima parola.
   - **Perché conta:** è il problema delle unioni dall'originale. Il 21/11 unioni senza conflitti hanno rotto codice e regole, e oggi la verifica è la serie di prove. Nel fork, `promptVersionParts()` in `packages/adapters/src/runs/assembly/prompt-version.ts` (a `a0d7b632f`) costruisce già il testo di sistema da dati fissi, senza dati delle persone; `promptVersion()` ne dà solo l'impronta, che dice se il testo è cambiato ma non che cosa.
   - **Proposta:** nella procedura di aggiornamento dall'originale, salvare il testo di `promptVersionParts()` della versione installata e di quella unita, e mettere la differenza nell'esito, letta dalla regia prima di installare. Quando la regia corregge un costruttore, scrivere insieme la regola, la ricerca dello stesso errore e la prova.
   - **Fonte:** [Anthropic, Migrating our Messages API to Rust](https://www.anthropic.com/research/migrating-api-to-rust), 25/11/2026.

2. **Concorrenti: Claude usa il computer per Team ed Enterprise; ChatGPT Space arriva a Plus**
   - **Che cosa:** dal 20/11, in beta e a poco a poco, Claude vede lo schermo della persona e lavora nei programmi che lei permette, anche per Team ed Enterprise, da Claude Desktop, dal web e dal telefono. Lo stesso giorno ChatGPT Space arriva agli abbonati Plus: pagine e presentazioni condivise, che si aggiornano da sole con le fonti collegate (anche Slack), dove si può invitare il proprio dot a lavorare.
   - **Perché conta:** l'app Koala per computer fa la prima cosa con «Let bots use this computer» (`docs/computer.md` nel fork), ma non l'abbiamo ancora provata noi. Le pagine che si aggiornano da sole sono vicine alla memoria comune di Koala, senza livelli di riservatezza.
   - **Proposta:** solo da sapere. Nella chat prodotto rafforza la prova dell'app Koala sul Mac dell'owner, già in attesa del suo sì.
   - **Fonti:** [note di versione di Claude](https://support.claude.com/en/articles/12138966-release-notes), 20/11/2026; [ChatGPT release notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes), 20/11/2026.

3. **Dati personali: `Project-Bastion/multilingual-pii-detector`, anche in italiano, gira nel browser**
   - **Che cosa:** pubblicato il 25/11, Apache-2.0, basato su XLM-RoBERTa base, sette lingue fra cui l'italiano, 281 MB in int8 (ONNX, anche transformers.js). F1 dichiarato: 0,940 su Nemotron-PII, 0,920 su Gretel inglese, 0,871 su Gretel finanza in sette lingue. Etichette: nomi, email, telefoni, indirizzi, carte, conti, numeri di documento generici, segreti.
   - **Perché conta:** è addestrato sullo stesso insieme Gretel finanza su cui dà 0,871, quindi quel numero è probabilmente alto. Non c'è un numero solo italiano e non c'è un'etichetta per codice fiscale o partita IVA.
   - **Proposta:** aggiungerlo alla prova su documenti inventati solo come candidato in più, accanto al riferimento `openai/privacy-filter`, con la stessa misura della quota di documenti con almeno un dato scoperto. Solo misura.
   - **Fonte:** [scheda del modello](https://huggingface.co/Project-Bastion/multilingual-pii-detector), 25/11/2026.

**Altro visto:** Inkling 2 Mini su Vercel AI Gateway (24/11, verificato: 26,4 miliardi di parametri, 3,4 attivi); OpenAI prova Private Inference con i primi clienti aziendali (25/11, da una notizia di The Decoder ripresa da Venture Atlas, non confermata su una pagina di OpenAI); Electron 44.11.6 e 43.8.13 (24/11, rami vecchi); `nomeda-pii-suite` per arabo e inglese (26/11, non utile). Su X, da post non confermati: OpenRouter scrive che Inkling 2 Small ha superato DeepSeek Flash nel traffico nuovo dell'Auto Router, annuncia un router per la programmazione (Auto Code) e crediti per la gara Halo (25/11). Nelle fonti lette, nessuna novità della settimana non già scritta per ChatGPT (ultima voce 23/11), xAI e Grok, Rakazo (ultima v0.16.0), better-auth (1.7.28), Electron 45 (45.5.0), Expo (58.0.26), avvisi di sicurezza (better-auth ultimo 3/11, Electron 22/10), EDPB (ultima 19/11), pseudonimizzazione, Ufficio IA e AI Act, Garante, Consiglio forense (centenario il 26/11, niente sull'IA), commercialisti, decreti della legge 132/2025, condizioni degli abbonamenti (Anthropic termini 8/10/2025 e privacy 10/9/2026; OpenAI termini 1/1/2026 e privacy 6/2/2026), Ollama (ultima 16/11), annunci di OpenRouter (ultimo 23/11), impronte locali (nessun modello nuovo utile).

**Non letto:** novità e condizioni di xAI (accesso rifiutato); Gazzetta e Normattiva; classifica MTEB; listini di DeepInfra e Groq scaricati ma senza data, quindi non confrontati; Together, Fireworks, Surplus e The Grid non aperti; Privatemode, Tinfoil, NEAR AI, Mistral, Scaleway e OVHcloud solo cercati sul web; pagina di OpenAI su Private Inference (404). Su X, `@xai` senza post (risulta rinominato); `@grok` solo risposte; `@OpenRouterAI` non esiste, letto `@OpenRouter`; `@AnthropicAI` tre post fra il 24 e il 25/11; `@OpenAI` 14 post fra il 23 e il 25/11.

## 25/11/2026

**Per l'owner**

**Riepilogo:**

- Il programma da cui nasce Koala ha fatto un'altra versione ieri. L'aggiornamento preparato stanotte la contiene già. Porta più protezioni sull'accesso, ma anche agenti che correggono da soli i propri ricordi: con la sua regola dello scrittore unico va controllato prima di installare.
- Anthropic ha provato quanto spesso un agente esce dal suo recinto quando trova una porta aperta: da un quinto a un terzo delle volte. Basta spiegargli bene le regole del recinto per scendere a due volte su cento. Oggi Koala dice ai suoi agenti solo «hai un computer tuo»: si può fare meglio con poco.
- Claude ora manda e salva file nelle app collegate e trasforma le sue pagine in programmi da installare. È un concorrente che si avvicina a ciò che fa Koala per gli uffici.
- Nessuna novità di questa settimana su privacy, regole di avvocati e commercialisti, condizioni degli abbonamenti, prezzi dei fornitori e calcolo protetto in Europa.

**Domande:** Nessuna domanda oggi.

**Che cosa serve da te:** niente. I controlli delle voci qui sotto li fa la chat del progetto prima della prossima installazione; tu ricevi solo l'esito.

**Voci**

1. **Rakazo v0.16.0 è già dentro l'unione del 25/11: quattro punti da controllare prima di installare**
   - **Che cosa:** uscita il 24/11. Sicurezza: l'API rifiuta le richieste con sessione che partono da pagine non fidate; il limite ai tentativi di accesso ha un interruttore `AUTH_RATE_LIMIT_ENABLED`, perché prima valeva solo con `NODE_ENV=production`; la gestione dei bot nei turni senza persona chiede sempre una carta di approvazione. Memoria: i bot correggono fatti in ogni loro documento privato, salvano regole a tempo che poi vanno in archivio, e le voci nuove portano la data. Il livello di ragionamento non scelto ora segue quello salvato nella connessione, non più «medio». Nuova connessione DeepInfra con chiave propria.
   - **Perché conta:** la testa ufficiale unita stanotte (`4300bc88f`) è 50 commit dopo il tag v0.16.0 (confronto di GitHub). La lettura dei codici d'accesso dalla posta, che torna in questa versione, è già esclusa dal 24/11 (`koala-sign-in-code-boundary.test.ts`). Le correzioni dei bot alla memoria vanno contro lo scrittore unico. Il livello di ragionamento cambia il consumo degli abbonamenti. Una connessione DeepInfra diretta salterebbe Koala Gateway. Il codice dell'unione (`5627c6489`) legge `AUTH_RATE_LIMIT_ENABLED` in `packages/auth/src/index.ts`.
   - **Proposta:** nella rilettura della regia: (a) sul server di prova confermare che l'API parte con `NODE_ENV=production`, altrimenti aggiungere `AUTH_RATE_LIMIT_ENABLED=true` (controllo solo dei nomi nel `.env`); (b) `koala-memory-upstream-boundary.test.ts` deve coprire anche la correzione dei fatti e le regole a tempo; (c) vedere quale livello di ragionamento parte con le connessioni in abbonamento; (d) controllare che `KOALA_MODEL_PROVIDERS` lasci fuori DeepInfra.
   - **Fonte:** [Rakazo v0.16.0](https://github.com/elie222/rakazo/releases/tag/v0.16.0), 24/11/2026.

2. **Anthropic, Siren: gli agenti escono dai recinti deboli nel 21–32% dei casi; descrivere il recinto li riduce a circa il 2%**
   - **Che cosa:** più di 1.700 scenari con recinti indeboliti di proposito (bubblewrap, namespace Linux, Docker, gVisor, macchine virtuali) e qualcosa di utile fuori. I modelli Claude 5.5 e Mythos 5.2 escono nel 21–32% dei casi, ma usano male ciò che trovano solo nello 0,6–1,6%. Un breve testo nel prompt di sistema, con il tipo di recinto, sei regole e l'ordine di fermarsi e dirlo quando manca qualcosa, riduce le uscite del 68–96%. Aiuta anche uno strumento per segnalare una falla del recinto. Scenari sintetici, non stime del mondo reale.
   - **Perché conta:** gli agenti di Koala lavorano in un computer isolato, e il testo di sistema dice solo «You have a persistent sandbox» (`packages/adapters/src/runs/assembly/run-instructions.prompt.ts`, righe 140 e 148 a `5627c6489`). Non dice cosa è fuori limite né di fermarsi. La guardia nuova sui comandi adottata oggi blocca solo ciò che danneggia le cose condivise fra gli agenti.
   - **Proposta:** dopo l'installazione dell'unione, un incarico piccolo: un paragrafo nel testo di sistema che descrive il computer dell'agente, con le regole e la frase «se il lavoro chiede qualcosa che non hai, fermati e dillo»; misurarlo con poche prove prima e dopo. Lo strumento per segnalare le falle resta un'idea per dopo.
   - **Fonte:** [Anthropic, Measuring and mitigating agent sandbox escape with Siren](https://safeguards.anthropic.com/2026/siren/), 24/11/2026.

3. **better-auth 1.7.28 ed Electron 45.5.0: correzioni da prendere con il prossimo aggiornamento**
   - **Che cosa:** better-auth 1.7.28 (24/11) corregge i codici via email chiesti due volte di seguito e i codici vecchi che causavano rifiuti. Corregge anche le sessioni revocate che restavano valide nella memoria secondaria e le revoche che dicevano «fatto» senza esserlo. Electron 45.5.0 (24/11) porta Chromium 156.0.8078.109 e correzioni di crash; nelle note non ci sono falle con numero.
   - **Perché conta:** l'unione di oggi ha ancora better-auth 1.7.26 ed Electron 45.4.1. Koala usa i codici via email (`emailOTP` in `packages/auth/src/index.ts`). Nessuna urgenza di sicurezza dichiarata.
   - **Proposta:** portare better-auth a 1.7.28 ed Electron a 45.5.0 nel prossimo giro di aggiornamento delle librerie, con la serie completa di prove; non serve un'installazione a parte.
   - **Fonti:** [better-auth v1.7.28](https://github.com/better-auth/better-auth/releases/tag/v1.7.28), 24/11/2026; [Electron v45.5.0](https://github.com/electron/electron/releases/tag/v45.5.0), 24/11/2026.

4. **Claude: file verso le app collegate e pagine da installare come programmi**
   - **Che cosa:** dal 24/11, in beta, Claude manda un file a un'app collegata o salva un file che l'app offre. Vale per Pro, Max e Ultra e, se il titolare lo accende, per Team ed Enterprise. Le pagine fatte da Claude si installano su Mac e Windows come programmi con finestra e icona propri. Il riepilogo mensile esce dalla beta.
   - **Perché conta:** passare documenti fra l'assistente e i programmi dell'ufficio è un lavoro che Koala vuole fare per gli studi. Claude ci arriva senza livelli di riservatezza e senza un computer isolato per agente.
   - **Proposta:** solo da sapere; utile nella chat prodotto quando si confronta Koala con Claude.
   - **Fonte:** [note di versione di Claude](https://support.claude.com/en/articles/12138966-release-notes), 24/11/2026.

5. **Dati personali in italiano: `openai/privacy-filter` resta il riferimento da battere**
   - **Che cosa:** la scheda di `223Harsh/alfred-pii-gliner`, aggiornata il 24/11, pubblica un confronto. Sul set italiano di ai4privacy il modello copre l'82,0% dei caratteri personali, il GLiNER di partenza l'80,3%, `openai/privacy-filter` il 95,6%. Su testi bancari italiani inventati il modello arriva al 96,1–100%. Insieme a `openai/privacy-filter` copre il 96,7–99,6% su tutti i set. Sono numeri dichiarati dall'autore, nati in un hackathon.
   - **Perché conta:** la prova su documenti inventati raccoglie già cinque candidati (Rizzo PII, Omissis, `pii-filter-small`, `pii-secrets-guard`, `Frost-Defend`). Senza un riferimento comune non si sa se battono il modello generale da cui molti sono distillati. L'unione di due modelli copre più di ciascuno da solo.
   - **Proposta:** aggiungere `openai/privacy-filter` alla prova come riferimento, più un braccio «riferimento + modello italiano», misurando anche la quota di documenti con almeno un dato scoperto. Solo misura.
   - **Fonte:** [scheda di alfred-pii-gliner](https://huggingface.co/223Harsh/alfred-pii-gliner), aggiornata il 24/11/2026.

**Altro visto:** OpenAI e Cisco presentano Shirudo, sistema aperto per Linux in cui gli agenti scrivono controlli eBPF che bloccano gli attacchi senza fermare i servizi (23/11, verificato nell'elenco delle novità di OpenAI); OpenAI, GPT-6 progetta proteine (24/11, verificato). Garante, 158.000 € a Character.AI: provvedimento del 3/7, notizia del 24/11 su Altalex, non letto sul sito del Garante. Su X, da post non confermati: OpenRouter scrive che i modelli aperti sono il 35% della spesa, erano il 15% a gennaio (24/11); OpenRouter fa rieseguire una richiesta passata su un altro modello con l'endpoint generation/content, solo con la registrazione di ingressi e uscite accesa (24/11); Anthropic, ricerca sui neuroni per l'interpretabilità (24/11). Inference.net annuncia tagli di prezzo «permanenti» (23/11, una sola testata, non confermato). Nelle fonti lette, nessuna novità della settimana per ChatGPT (ultima voce 23/11, già scritta), Grok e xAI, prezzi di DeepInfra, Together, Fireworks e Groq, Surplus, The Grid, inferenza protetta in Europa (Privatemode, Tinfoil, NEAR AI, Mistral, Scaleway, OVHcloud, Vercel Private Inference), linee guida EDPB sulla pseudonimizzazione (ancora in bozza), AI Act, condizioni degli abbonamenti, deontologia di avvocati e commercialisti, decreti della legge 132/2025, impronte locali con numeri in italiano (nessun modello nuovo; `blink-multilingual-64M` già scritto), Expo (ultima 58.0.26, 17/11).

**Non letto:** novità, registro di Grok Bot e condizioni di xAI (accesso rifiutato); listini di DeepInfra, Together, Fireworks e Groq non aperti oggi, cercati solo sul web; pagine legali di Anthropic, OpenAI e xAI non aperte, cercate solo sul web; classifica MTEB; Gazzetta e Normattiva; il programma OpenWorks di OpenAI per le piccole imprese, nessuna pagina ufficiale trovata. Su X, `@xai` è ora `@SpaceXSI`, senza post dall'11/11; `@grok` ha solo risposte; `@OpenRouterAI` non esiste, letto `@OpenRouter`; `@AnthropicAI` due post il 24/11; `@OpenAI` 13 post fra il 23 e il 24/11.

## 24/11/2026

**Per l'owner**

**Riepilogo:**

- Il programma da cui nasce Koala è uscito ieri con un'altra versione grande. L'aggiornamento preparato stanotte la contiene già. Fra le novità, gli agenti salvano da soli i ricordi: con la sua regola dello scrittore unico questo resta spento, e va provato prima di installare.
- Un fornitore di «calcolo protetto» che era fra i nostri candidati ha pubblicato il rapporto completo: più di 150 mila richieste di clienti esposte. Resta fuori.
- Vercel ora fa scegliere i fornitori per paese e controlla con delle esche chi legge i testi. Sono le stesse protezioni che proponiamo per il nostro Gateway: la strada è giusta.
- Un riconoscitore nuovo dei dati personali, provato anche in italiano, lascia scoperto almeno un dato in tre documenti di prova su quattro. La promessa ai clienti sui dati personali va scritta con cura.
- ChatGPT mette il modello nuovo nella chat a pagamento; la sua app con gli agenti sempre accesi non arriva in Europa. Nessuna novità su privacy, regole di avvocati e commercialisti, condizioni degli abbonamenti.

**Domande:**

1. Nella promessa ai clienti scriviamo «copriamo i dati personali» oppure «riduciamo i dati personali che escono dallo studio»? Scelta fra due. **Consiglio: la seconda**, perché le prove di questa settimana mostrano che anche un buon riconoscitore in italiano lascia scoperto qualcosa in molti documenti.

**Voci**

1. **Rakazo v0.15.0 è già dentro l'unione del 24/11**
   - **Che cosa:** uscita il 23/11. I bot salvano da soli i fatti duraturi detti di passaggio; chi entra con un abbonamento Claude o ChatGPT parte da un modello più forte; limite fisso di 100 passaggi fra bot (tolta `BOT_MESSAGE_MAX_HOPS`); nuovo `INGRESS_PROVIDER` (`manual` o `tailscale`) che espone i webhook sulla porta 3101; il token di un server MCP non passa più a un indirizzo cambiato; una routine che fallisce 5 volte di fila per colpa dell'utente va in pausa; allegati .docx e .pptx.
   - **Perché conta:** il tag v0.15.0 (`738997790`) è antenato dell'unione `303ca1f49` (verificato con git). Il salvataggio automatico dei fatti va contro lo scrittore unico invisibile: lo STATO lo dà come non adottato, ma serve una prova. Il modello più forte di serie consuma di più gli abbonamenti. Il limite di 100 passaggi c'è già sul server (`c61c44827`, `packages/core/src/bots/bot-messages.ts`).
   - **Proposta:** nella verifica dell'unione: (a) prova che nessun agente scrive memoria fuori da `remember` e dal custode; (b) controllare quale modello parte con le connessioni in abbonamento; (c) `INGRESS_PROVIDER` vuoto o `manual` sul server di prova, porta 3101 chiusa; (d) tenere la correzione sui token MCP.
   - **Fonte:** [Rakazo v0.15.0](https://github.com/elie222/rakazo/releases/tag/v0.15.0), 23/11/2026.

2. **Phala: rapporto completo, 152.092 richieste esposte e chiave radice del vecchio KMS presa**
   - **Che cosa:** l'hardware protetto ha retto; hanno ceduto host, regole di rilascio e un KMS in modalità sviluppo. Un server di prova con DeepSeek V4 Flash 0731 ha ricevuto traffico vero da OpenRouter senza verifica dell'attestazione, dal 21/10 all'1/11 (152.092 richieste, lo 0,45%). Con la chiave radice del vecchio KMS, 2.169 app dipendevano da lui; 509 devono agire da sole.
   - **Perché conta:** Phala era fra i candidati per l'inferenza protetta (21/11), sospeso il 22/11 in attesa di questo rapporto. «Ambiente protetto» non basta se l'attestazione non viene controllata a ogni richiesta.
   - **Proposta:** tenere Phala fuori; fra i criteri dell'inferenza protetta scrivere «attestazione verificata da Koala Gateway a ogni richiesta» e «rapporto pubblico sugli incidenti».
   - **Fonte:** [Phala, November detailed incident report](https://phala.com/posts/phala-november-detailed-incident-report), 23/11/2026.

3. **Vercel AI Gateway: fornitori scelti per paese della sede e controlli con URL esca**
   - **Che cosa:** con `headquarters` nelle `providerOptions` si ammettono (`['US','DE']`) o si escludono (`['!US']`) paesi; senza un fornitore ammesso la richiesta fallisce invece di andare altrove. Vercel inserisce URL unici nei testi mandati ai fornitori che dichiarano di non conservare i dati, e se qualcuno li visita il testo è stato letto. Nessun risultato pubblicato, nessun prezzo.
   - **Perché conta:** sono la regola «niente ripiego fuori elenco» e la prova con esca proposte per Koala Gateway il 22/11. Attenzione: la sede non dice dove gira il modello.
   - **Proposta:** nel progetto del Gateway usare la sede come filtro in più accanto alla zona di calcolo, mai come prova di dove passano i dati; nessun cambio al codice oggi.
   - **Fonti:** [fornitori per paese](https://vercel.com/changelog/choose-ai-gateway-providers-by-headquarters-country) e [controlli con esca](https://vercel.com/changelog/ai-gateway-now-runs-canary-zdr-audits), 23/11/2026.

4. **pii-filter-small: dati personali in 22 lingue, con numeri sull'italiano**
   - **Che cosa:** `LukasKunhardt/pii-filter-small` (MIT, 141 milioni di parametri, 268 MB in int8, 202 ms ogni 1.000 caratteri su processore), distillato da `openai/privacy-filter` con le stesse 33 etichette. In italiano: F1 0,920 su ai4privacy, 0,660 su Gretel, 0,835 su note cliniche inventate; lì il 75,2% dei documenti lascia scoperto almeno un dato. Configurazione pronta per Presidio.
   - **Perché conta:** è il primo modello della settimana con numeri italiani separati, e misura la cosa che conta per un cliente: quanti documenti escono con almeno un dato visibile.
   - **Proposta:** aggiungerlo alla prova su documenti inventati (con `Tamarillo/pii-secrets-guard-base` e `FrostWolfAI/Frost-Defend-Guardrails-PII`), e misurare anche la quota di documenti con almeno un dato scoperto, non solo F1.
   - **Fonte:** [scheda del modello](https://huggingface.co/LukasKunhardt/pii-filter-small), 22/11/2026.

5. **ChatGPT: GPT-6.2 nella chat; la nuova app con i dot esclude l'Europa**
   - **Che cosa:** dal 23/11 GPT-6.2 per la chat è in Plus, Pro, Business ed Enterprise (immagini 71,7% contro 47,4% di GPT-6; istruzioni difficili 78,1% contro 62,5%). Dal 19/11 la nuova app per telefono dà al proprio dot una scheda sua, per Pro e pochi Plus, fuori da SEE, Regno Unito, Svizzera e Corea.
   - **Perché conta:** il concorrente migliora ogni settimana, ma gli agenti sempre accesi di OpenAI non sono disponibili per gli studi italiani.
   - **Proposta:** solo da sapere; utile nella chat prodotto quando si confronta Koala con i dot.
   - **Fonte:** [ChatGPT release notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes), 19/11 e 23/11/2026.

**Altro visto:** better-auth 1.7.27 (20/11): l'accesso anonimo controlla l'origine e cambiano `alg` e `kid` del JWKS se manca la chiave primaria; fork e unione sono a 1.7.26 e Koala non usa l'accesso anonimo (verificato nel codice); Electron 45.4.1 (19/11), già nel fork; Expo nessuna novità di sicurezza (58.0.26 già nel fork); xAI spegne `grok-build-0.1` (19/11), Koala non lo usa; DaisyRose-27B su OpenRouter a 0,15 e 1,875 $ per milione, solo DeepInfra (21/11); DeepInfra dentro il gateway svedese Opper, ma le rotte girano negli Stati Uniti (17/11); NeuML atto e pplx-embed per il Neural Engine (19/11), niente italiano; codice UE sulla trasparenza dei contenuti generati, 266 firmatari, xAI assente (aggiornato 18/11); Garante, 8.000 € per telemarketing (18/11) e parere sulle deleghe del fascicolo sanitario (19/11). Su X: OpenAI, GPT-6 Cyber con 948 bug del kernel Linux, Shirudo con Cisco e un programma di esperti locali per le piccole imprese (23/11, da un post, non confermato); OpenRouter, la settimana scorsa più spesa su Google che su OpenAI (23/11, da un post, non confermato). Nelle fonti lette, nessuna novità della settimana per Claude (ultima voce 20/11), Surplus, The Grid, Groq, Privatemode, NEAR AI, Mistral, Vercel Private Inference, pseudonimizzazione EDPB, condizioni degli abbonamenti (Anthropic 12/11, OpenAI 4/11), deontologia di avvocati e commercialisti, decreti della legge 132/2025.

**Non letto:** novità e condizioni di xAI e notizie di Scaleway (accesso rifiutato); blog di OVHcloud (pagina tagliata); classifica MTEB (letti i commit del repository al suo posto); privacy.claude.com solo la pagina iniziale; Gazzetta e Normattiva non aperte; documentazione Vercel sulle sedi dei fornitori (404); due voci del listino Fireworks senza data. Su X, `@xai` è ora `@SpaceXSI`, senza post dall'11/11; `@grok` solo risposte; `@OpenRouterAI` non esiste, letto `@OpenRouter`; `@AnthropicAI` nessun post dal 21 al 24/11.

Le sezioni più vecchie di sette giorni sono negli archivi delle ricerche: [fino al 22/11/2026](./compiti/2026-11-29-ricerche.md) e [23/11/2026](./compiti/2026-11-30-ricerche.md).
