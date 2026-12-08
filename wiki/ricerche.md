---
title: Ricerche
description: Novità verificate per Koala, una sezione al giorno, la più recente in cima. Ogni voce propone, non decide.
tags:
  - ricerche
updated_at: 2026-12-08T11:55:00Z
---
# Ricerche

La cadenza prevista era ogni mattina, con l'automazione `koala-ricerche`. Le ricerche propongono soltanto: niente qui è deciso. L'ultima sezione di questa pagina è del 02/12/2026. La pagina non documenta sezioni dopo quella data. Le decisioni sul prodotto dal 5/12 stanno in [decisioni](./decisioni.md).

## 02/12/2026

**Per l'owner**

**Riepilogo:**

- Il programma da cui nasce Koala ha fatto uscire una versione grande, con circa 400 novità. Cambia un punto delicato: alcune impostazioni valgono per tutta la persona e non più per un solo ufficio. Per Koala, dove un consulente lavora per più clienti, va controllato prima di prenderla. Porta anche nove correzioni di sicurezza.
- Hetzner, l'azienda tedesca del nostro server di prova, vende da ieri il calcolo per modelli aperti solo in Europa. Dichiara di non conservare i dati e costa poco. Può diventare una strada europea per i dati dei clienti, ma è una promessa scritta e non una protezione che possiamo controllare.
- Da oggi la legge europea sull'intelligenza artificiale chiede a chi vende un sistema che scrive testi di marcarli come prodotti da una macchina. Va capito se vale anche per Koala, prima di venderlo.
- Grok Bot ora fa partire i lavori degli agenti quando arriva un evento, come una mail o un messaggio, e li lascia comprare entro un tetto. La concorrenza corre sulle stesse cose dei bot Koala.
- Nessuna novità della settimana sui prezzi degli abbonamenti e sulle regole di avvocati e commercialisti. Oggi i post su X non sono stati letti.

**Domande:**

1. Facciamo controllare all'avvocato, insieme alla pagina del sito, anche se Koala deve marcare i testi scritti dai suoi agenti? Sì o no. **Consiglio: sì**: l'obbligo vale da oggi per chi vende sistemi che scrivono testi, e un parere ora costa meno che rifare il prodotto dopo.
2. Mettiamo Hetzner fra i fornitori da provare per i dati dei clienti non riservati, solo con dati inventati? Sì o no. **Consiglio: sì**: è in Europa, dichiara di non tenere i dati e costa meno dei fornitori americani, ma la scelta per livello resta tua e di Jack.

**Voci**

1. **Rakazo v0.17.0: le impostazioni passano dallo spazio alla persona, più nove correzioni di sicurezza**
   - **Che cosa:** il 1/12 è uscita la versione v0.17.0, la prima dopo la v0.16.0 del 24/11, con circa 400 PR. Le impostazioni ora valgono per l'account e non per lo spazio aperto (#7342). Il fornitore di memoria si sceglie una volta per l'account, e ogni spazio lo può sostituire (#7343). In uno spazio condiviso, il turno di un membro legge il fornitore del titolare con un'eccezione `runAsSystem`. La cassaforte (Vault) mostra i bot di tutti gli spazi e salva la scelta in ognuno (`everySpace`). Fra le correzioni di sicurezza: solo chi ha creato il bot salva un innesco webhook, GitHub o email sulle sue routine (#7364). Ci sono anche `cross-spawn` ed `engine.io` aggiornati (GHSA-ghv9-86vm-4v8m, GHSA-v775-f652-7rv6).
   - **Perché conta:** il fork è fermo a `a0d7b632f` del 26/11 e l'automazione degli aggiornamenti è spenta dal 27/11. Nel fork non ci sono ancora né `everySpace` né `canUseInboundTriggers` (verificato con git). Un consulente (`isConsultantAccount`) appartiene a più spazi di clienti. Con la cassaforte per account, una sua scelta potrebbe dare una credenziale ai bot di un altro cliente. Con la memoria del titolare letta come sistema, la lettura potrebbe saltare le barriere di Koala.
   - **Proposta:** alla ripresa della corsa sulle procedure condivise, partire dalla v0.17.0. Aggiungere due prove PostgreSQL con il ruolo ristretto di Koala. Prima prova: un consulente in due spazi salva una voce della cassaforte, e i bot dello spazio dell'altro cliente non la ricevono. Seconda prova: l'agente di un ospite non legge la memoria del titolare attraverso `runAsSystem`. Le correzioni di sicurezza si possono prendere anche da sole, prima del resto.
   - **Fonti:** [CHANGELOG 0.17.0](https://github.com/elie222/rakazo/blob/main/CHANGELOG.md), [#7372](https://github.com/elie222/rakazo/pull/7372), [#7342](https://github.com/elie222/rakazo/pull/7342), [#7343](https://github.com/elie222/rakazo/pull/7343), [#7364](https://github.com/elie222/rakazo/pull/7364), 1/12/2026.

2. **Hetzner Inference API: modelli aperti solo in Europa, senza conservazione dichiarata**
   - **Che cosa:** il 1/12 Hetzner ha trasformato in prodotto la prova gratuita di agosto. Offre GLM 5.3, GLM 5.3 Flash (legge anche le immagini), Kolibri 1 di Aleph Alpha e le impronte BGE M3. Gira solo nei centri dati europei, secondo il GDPR e con ISO/IEC 27001:2022. La pagina dice: «We neither store your inputs nor the models' outputs, use them for training purposes, or share them with third parties». Fa eccezione la cache dei prompt, che resta per poco nella memoria delle GPU. È compatibile con le API di OpenAI e Anthropic e ha un tetto di spesa in euro. I prezzi per milione di token, IVA esclusa, sono questi. GLM 5.3 Flash: 0,10 € in entrata e 0,40 € in uscita. GLM 5.3: 0,63 € e 2,52 €. Kolibri 1: 0,07 € e 0,28 €. BGE M3: 0,01 €.
   - **Perché conta:** è il primo fornitore europeo con prezzo pubblico e conservazione zero dichiarata, ed è lo stesso fornitore del server di prova. In attesa dell'owner e di Jack ci sono le destinazioni per livello e le macchine europee. Non è un ambiente protetto: Hetzner potrebbe vedere i dati, e la conservazione zero è solo un impegno. Per confronto, DeepSeek V4.1 Flash costa 0,30 / 1,20 $ da Together (voce del 30/11).
   - **Proposta:** chiedere alla chat del Koala Gateway di leggere l'accordo sul trattamento dei dati e la pagina sulla protezione dei dati di Hetzner Docs. Se l'owner dice sì, fare una prova con dati inventati per un livello non riservato: qualità in italiano e costo per compito. Nessuna adozione.
   - **Fonti:** [Hetzner, NEWS: Hetzner Inference API](https://www.hetzner.com/blog/news-hetzner-inference-api-nutze-open-weight-ki-modelle/), 1/12/2026; [listino](https://www.hetzner.com/ai/inference-api/).

3. **AI Act: da oggi la marcatura dei contenuti generati vale per tutti i fornitori**
   - **Che cosa:** il 2/12 finisce il periodo di transizione. Anche i fornitori di sistemi messi sul mercato prima del 2/8/2026 devono rendere audio, immagini, video e testi generati «technically detectable», in un formato leggibile dalle macchine, per esempio una filigrana. L'autorità finlandese precisa che l'obbligo nuovo tocca i fornitori. Chi usa l'IA ha gli obblighi di etichetta già in vigore da agosto.
   - **Perché conta:** quando Koala si vende con il suo nome, potrebbe contare come fornitore di un sistema che scrive testi. Oggi né Rakazo né il fork marcano i testi. Privatemode ha appena aggiunto una filigrana ai testi dei suoi modelli (v1.65.0, 28/11): una strada esiste già.
   - **Proposta:** mettere la domanda nella rilettura dell'avvocato già prevista per il sito: Koala è fornitore ai sensi dell'articolo 50 e deve marcare i testi? Fino alla risposta, solo da sapere.
   - **Fonte:** [Traficom, Requirement to mark AI-generated content will be extended in December](https://www.traficom.fi/en/news/requirement-mark-ai-generated-content-will-be-extended-december), 30/11/2026; [note di Privatemode v1.65.0](https://docs.privatemode.ai/release), 28/11/2026.

4. **Grok Bot 1.4.0 e 1.6.0: lavori che partono da un evento e routine che comprano**
   - **Che cosa:** il 30/11 la versione 1.4.0 fa partire le routine quando arriva un evento: Slack, GitHub, Teams, Linear, Sentry, PagerDuty, Gmail, la posta del bot o un webhook, con filtri. Una routine autorizzata conclude un acquisto entro un tetto («Let this routine buy»). I responsabili mettono in pausa o cancellano le routine personali di un membro. Una condivisione che supererebbe una restrizione di accesso viene rifiutata con il motivo. Il 1/12 la versione 1.6.0 rende le routine più stabili: quella di un bot personale condiviso con un team si spegne e lo dice.
   - **Perché conta:** è la stessa strada delle routine di Rakazo, che nella v0.17.0 aggiunge anche gli inneschi da server MCP. Grok Bot porta ai piccoli uffici agenti che reagiscono da soli e regole di accesso sulla condivisione, cioè la promessa di Koala.
   - **Proposta:** metterla nella chat prodotto con Jack fra le mosse dei concorrenti. Il confronto da mostrare: in Koala un agente non spende e non manda fuori niente senza una persona, e i livelli di riservatezza valgono anche per le routine.
   - **Fonte:** [note di versione di Grok Bot](https://grok.com/product/bot/changelog), 30/11 e 1/12/2026.

5. **Dati personali: `newmean-pii` 1.7.2 rimette i valori veri nella risposta del modello**
   - **Che cosa:** il 26/11 la libreria ha aggiunto una cassaforte. Ogni valore riceve un segnaposto numerato e stabile, come `[PERSON_1]`, e la libreria lo rimette nella risposta del modello e negli argomenti degli strumenti scelti. Gli altri strumenti ricevono i segnaposto. Funziona con i middleware dell'AI SDK di Vercel e di LangChain e maschera anche i risultati degli strumenti. Il modello `newmean-ai/pii-nano` ha licenza Apache-2.0 e l'italiano fra le lingue dichiarate.
   - **Perché conta:** è lo schema della pseudonimizzazione che serve al Koala Gateway: il modello vede solo segnaposto e la persona legge i valori veri. Il pezzo difficile, rimettere i valori anche negli strumenti, qui è già scritto.
   - **Proposta:** aggiungere `pii-nano` alla prova su documenti inventati in italiano, accanto a `openai/privacy-filter`, `Project-Bastion/multilingual-pii-detector`, `coo-quack/mmBERT-pii-sentinel` e la famiglia `piily`. Leggere il codice della cassaforte come riferimento per il Gateway. Solo misura.
   - **Fonti:** [newmean-pii 1.7.2](https://github.com/newmean-ai/pii/releases/tag/1.7.2), 26/11/2026; [scheda di pii-nano](https://huggingface.co/newmean-ai/pii-nano).

**Altro visto:**

- **Electron 45.6.0 e 44.12.0** (2/12): solo correzioni, nessun avviso di sicurezza nuovo dopo quelli del 30/11.
- **Claude** (1/12): Claude per Apple Watch su tutti i piani, spento di serie per Enterprise; nel riepilogo mensile c'è il tempo passato con Claude.
- **ChatGPT** (1/12): ricerca di film e orari al cinema, solo negli Stati Uniti.
- **Vercel** (1/12): sull'AI Gateway il ripiego può usare le chiavi o i modelli privati del cliente. Egress Firewall in beta privata; GLM 5.4 ed Ergo 1.0 di Amazon sul Gateway.
- **Calcolo protetto:** Phala porta `api.redpill.ai` a soli modelli in ambiente protetto, con un aggiornamento di sicurezza anticipato (1/12). Privatemode v1.65.0 (28/11) permette di ricostruire dai sorgenti l'immagine che serve i modelli. Il sito `confidentialinference.net` (2/12) conta sempre 9 percorsi verificati da capo a fondo, tutti di Tinfoil.
- **Surplus** trovato: è `surplusllm.com`. Il 1/12 ha aggiunto limiti di spesa per le chiavi degli agenti.
- **Riforma dell'ordinamento forense** (D.Lgs. 25/11/2026 n. 216, Gazzetta del 25/11): fra le materie di formazione dei praticanti c'è l'«utilizzo degli strumenti digitali e dell'intelligenza artificiale nell'esercizio dell'attività professionale». Nessuna regola deontologica nuova del CNF o dei commercialisti.
- **Fivo** (1/12), da un post, non confermato: apertura al pubblico della sua memoria aziendale per gli agenti.
- **Impronte che girano in locale:** `knowledgator/EdgeCoder-Multilingual-61M` (25/11) e `ibm-granite/granite-embedding-748m-vision-r2` (aggiornato il 1/12) dichiarano l'italiano. Nessuno dà numeri per l'italiano da solo.
- **OpenRouter-Stripe:** l'annuncio è del 19/8, oltre i 7 giorni.

Nelle fonti lette, nessuna novità della settimana non già scritta per:

- Anthropic news (9/11), condizioni Anthropic (12/11), privacy.claude.com e politiche OpenAI (senza date), privacy Enterprise di OpenAI (8/1);
- listini di DeepInfra, Together, Fireworks e Groq (senza data); OpenRouter (articoli del 1–2/12 solo di guida);
- EDPB (25/11), Ufficio IA (25/11), Garante (27/11);
- CNF (avviso elezioni del 1/12, nulla sull'IA) e commercialisti (nessuna data recente);
- Expo (58.1.0 del 26/11), better-auth (1.7.29 e 1.8.0-beta.12 del 28/11, ultimo avviso 3/11);
- Ollama (blog del 16/11, 0.40.20-rc1 del 28/11, niente sulle impronte);
- T3 Code: nessun commit nuovo sul marchio (24/11) e sulla raccolta dei dati (26/11).

**Non letto:**

- X: Grok non disponibile, accesso scaduto («Grok sign-in expired»). Nessun account letto: `@xai`, `@grok`, `@AnthropicAI`, `@OpenAI`, `@elie2222`, `@theo`, `@build`, `@fivo_ai`.
- Scaleway, Gazzetta Ufficiale (solo il fascicolo del 25/11), Normattiva e classifica MTEB: non aperti.
- Le altre notizie di Codex non le ho verificate sulle pagine, quindi restano fuori: prezzi di Gemini 4, GPT-5.6 Sol, Ergo su Bedrock, Requesty, Boundless e MartLLM; nota di undici Stati sui dati di addestramento; lettere sulla bozza EDPB di linee guida sull'anonimizzazione; `oscura-atti`.

## 01/12/2026

**Per l'owner**

**Riepilogo:**

- Il programma da cui nasce Koala cambia una regola d'ingresso. Chi ha creato l'account con un indirizzo Gmail o iCloud ora entra nello stesso account anche con «Continua con Google» o con Apple. È più comodo per i clienti. Arriverà con la prossima unione e va provato con le regole di Koala prima di accenderlo.
- Mistral, l'azienda francese, ha reso libero un modello che trova foto e video partendo da una frase, anche in italiano. Un giorno potrebbe servire per cercare negli archivi dei clienti senza mandarli fuori dall'ufficio. Per ora è solo da sapere.
- Claude porta agli uffici i nuovi progetti: si affida a Claude un lavoro che continua in una sola conversazione. Per i clienti Team si accende da solo dal 9 dicembre. È la stessa promessa dei bot Koala: la concorrenza si avvicina.
- Ieri sono uscite falle di sicurezza nel programma su cui gira l'app Koala per computer. La nostra versione è già corretta: non ci toccano.
- Nessuna novità della settimana su prezzi, condizioni degli abbonamenti, regole europee e italiane, regole di avvocati e commercialisti. Oggi i post su X non sono stati letti.

**Domande:**

Nessuna domanda oggi.

**Voci**

1. **Rakazo: chi ha un account Gmail o iCloud entra anche con Google o Apple, senza passaggi in più**
   - **Che cosa:** la PR #7225, unita il 30/11 e non ancora in una versione, lascia unire Google e Apple a un account già esistente. Funziona quando il fornitore ospita la casella: Gmail o il dominio Workspace con cui si entra per Google, gli indirizzi iCloud e quelli di inoltro per Apple. Prima l'accesso si fermava sempre con un errore (#7216, stesso giorno, ne ha riscritto il testo). Restano tre condizioni: il fornitore dichiara l'email verificata, l'email dell'account esistente è verificata, i due indirizzi coincidono. Un account locale non verificato viene ancora rifiutato. Gli altri accessi, compreso l'OpenID Connect generico, restano senza unione. Secondo la PR, Google e Apple non valgono mai come prova per le azioni delicate.
   - **Perché conta:** il fork (`a0d7b632f`) ha oggi l'unione implicita spenta (`disableImplicitLinking: true`, `trustedProviders: []` in `packages/auth/src/index.ts`). La accende solo per gli accessi del registro aziendale (`directoryClaim`). Google e Apple ci sono già fra gli accessi possibili (verificato con git). Nello stesso file, gli account dei consulenti (`isConsultantAccount`) si registrano senza l'obbligo di verificare l'email. La regola nuova chiede un'email verificata, quindi va confermato che quegli account non risultino verificati senza prova.
   - **Proposta:** alla prossima unione, far girare nel fork i nuovi test di accesso di Rakazo. Aggiungere un caso Koala: un account consulente con indirizzo Gmail mai verificato non si unisce all'accesso Google. Un account verificato si unisce e mantiene i suoi livelli di accesso Koala.
   - **Fonti:** [Rakazo #7225](https://github.com/elie222/rakazo/pull/7225) e [#7216](https://github.com/elie222/rakazo/pull/7216), unite il 30/11/2026.

2. **Mistral Multimodal Embed («Clipstral»): impronte aperte per immagini, video e testo in più lingue**
   - **Che cosa:** il 30/11 Mistral ha pubblicato il modello con licenza Apache 2.0, pesi e codice su Hugging Face. Ha 1,24 miliardi di parametri: 409 milioni per le immagini, 50 milioni per il video, 783 milioni per il testo. Il testo non ha un limite fisso di lunghezza. Sul banco XM3600, con didascalie in 36 lingue, ottiene 59,7 di R@1, e le 35 lingue diverse dall'inglese vanno come l'inglese. Serve a cercare e classificare immagini e video partendo da un testo.
   - **Perché conta:** è il primo modello di impronte aperto ed europeo della prova per tema. Non sostituisce le impronte del testo usate dalla ricerca nella memoria: Mistral non dà numeri per la ricerca da testo a testo né per l'italiano da solo. Può servire per cercare negli allegati dei clienti, foto e scansioni comprese, senza mandarli fuori.
   - **Proposta:** solo da sapere. Se un giorno si cercano foto e scansioni, misurarlo sul Mac per memoria e velocità.
   - **Fonte:** [Mistral, Introducing Mistral Multimodal Embed](https://mistral.ai/news/mistral-multimodal-embed/), 30/11/2026; [scheda su Hugging Face](https://huggingface.co/mistralai/Mistral-Multimodal-Embed).

3. **Claude: i nuovi progetti in beta per Team ed Enterprise, accesi di serie per Team dal 9/12**
   - **Che cosa:** dal 30/11 la nuova versione dei progetti è in beta per Team ed Enterprise. Si affida a Claude «a stream of related work in one conversation». Il titolare la accende nelle impostazioni dell'organizzazione. Per le organizzazioni Team idonee si accende da sola dal 9 dicembre, salvo «Keep disabled».
   - **Perché conta:** è la promessa di Koala (un collega che segue un lavoro nel tempo) portata negli uffici che già pagano Claude. Si somma all'uso del computer per Team ed Enterprise (voce del 26/11) e alle pagine come app (voce del 29/11).
   - **Proposta:** metterla nella chat prodotto con Jack fra le mosse dei concorrenti. Il confronto da mostrare: Koala tiene i livelli di riservatezza e i dati dello studio sotto le sue regole.
   - **Fonte:** [note di versione di Claude](https://support.claude.com/en/articles/12138966-release-notes), 30/11/2026.

4. **Electron: cinque avvisi di sicurezza il 30/11, il fork non è toccato**
   - **Che cosa:** il 30/11 Electron ha pubblicato cinque avvisi. Il più grave (alto) riguarda `protocol.registerSource`: uno schema registrato con `supportFetchAPI` ma senza `corsEnabled` si poteva leggere da altre origini. Gli altri riguardano il controllo d'integrità ASAR su macOS, `setCertificateVerifyProc`, le finestre aperte dai link e Web Serial. Le versioni corrette partono da 45.1.0 e 44.10.0.
   - **Perché conta:** l'app Koala per computer usa Electron 45.4.1 (`apps/desktop/package.json` del fork) e non usa `registerSource`, il fusibile ASAR o `setCertificateVerifyProc` (verificato con git). Nessuna azione.
   - **Proposta:** solo da sapere. Al prossimo giro delle librerie restare a 45.1.0 o più.
   - **Fonte:** [avvisi di sicurezza di Electron](https://github.com/electron/electron/security/advisories), 30/11/2026.

**Altro visto:**

- **Rakazo, unite il 30/11–1/12:** #7286 (sandbox di DigitalOcean come fornitore dei computer dei bot); #7314 (strumenti delle pagine sui computer Kubernetes); #7206 (Team Computers sul proprio account Boat); #7179 (modelli dell'organizzazione nel selettore principale); #6582 (il testo in cache non cambia quando il computer si collega); #7303 e #7311 (seguiti dell'accesso OAuth dei client MCP del 30/11). Exact: pre-versione 0.1.0-alpha.4 (30/11) e #7268 (creare l'account e recuperare la password dentro Exact). Nessuna versione dopo v0.16.0.
- **ChatGPT** (30/11): ricerca di eventi dal vivo con link ai biglietti, solo negli Stati Uniti.
- **Vercel** (30/11): niente su Private Inference. Il desktop di una Sandbox si vede e si guida dal browser (screen-relay) e le sessioni Sandbox hanno webhook di avvio e arresto.
- **Claude, linked billing:** la pagina d'aiuto è aggiornata questa settimana. C'è un limite di spesa per ogni app, e un'app in prova deve avere un limite di 50 $ o meno. Il resto è già scritto il 20/11.
- **Garante:** multa di 805 milioni a Meta (14/11) e via libera all'IA nelle scuole (16/11), entrambi oltre i 7 giorni.
- **T3 Code:** nessun commit nuovo sul marchio (ultimo 24/11) e sulla raccolta dei dati (ultimo 26/11).

Nelle fonti lette, nessuna novità della settimana non già scritta per:

- Anthropic news (20/11), condizioni Anthropic (12/11), privacy.claude.com e politiche OpenAI (senza date), privacy Enterprise di OpenAI (8/1);
- OpenRouter (26/11); listini di DeepInfra, Together, Fireworks e Groq (senza data);
- EDPB (25/11), Ufficio IA (23/11), Garante (30/11: semafori di Piacenza e agenda);
- CNF (26/11) e commercialisti (nessuna data recente);
- Expo (18/11), better-auth (1.7.29 e 1.8.0-beta.12 del 28/11, ultimo avviso 3/11);
- Ollama (0.40.20-rc0 del 28/11, niente sulle impronte);
- Tinfoil (19/11), Phala (23/11), NEAR AI (11/11), Privatemode e OVHcloud (senza date).

**Non letto:**

- X: Grok non disponibile, accesso scaduto («Not signed in»). Nessun account letto: `@xai`, `@grok`, `@AnthropicAI`, `@OpenAI`, `@elie2222`, `@theo`, `@build`.
- Scaleway news: accesso rifiutato (403).
- Surplus, The Grid, Gazzetta Ufficiale, Normattiva e classifica MTEB: non tentati.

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
- Aggiunta della regia, 27/11 pomeriggio, su segnalazione dell'owner («Mi sembra una proposta meravigliosa per koala», riferita dalla chat di regia): **Orbio Compute**, annunciato oggi su X da `@orbiodotso` come inferenza privata «sul proprio stack», con DeepSeek V4.1 Flash «Uncensored» in ambiente protetto. Il post non si è aperto (402); `orbio.so/compute` dà 404 e `docs.orbio.so` non esiste. Letti `orbio.so`, `orbio.so/privacy` e `orbio.so/terms`: i dati si trattano «in the United States and other countries», sede a Cheyenne (Wyoming), nessun accordo sul trattamento dei dati per l'Europa; la riservatezza di un percorso privato «depends on its provider's hardware and software, which we do not control» e come fornitori dell'inferenza privata sono nominati Phala e NEAR AI, non un loro stack (la pagina può non essere ancora aggiornata); nessun hardware, nessun indirizzo di attestazione verificabile da un programma nostro; nessun prezzo; pagamento con saldo prepagato (carta via Stripe, oppure crediti CREDIT e portafoglio); non conservano il testo di domande e risposte, solo i conteggi. NEAR AI pubblica già lo stesso modello in versione «abliterated», cioè con i filtri tolti, e dice che gira su infrastruttura di un partner. **Proposta:** non adottarlo per i dati dei clienti finché non ci sono server in Europa o un accordo sui dati valido in Europa, un'attestazione controllabile e prezzi in euro con fattura; resta adatto alle prove con dati inventati, dove già lo usiamo.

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

Le sezioni più vecchie di sette giorni sono negli archivi delle ricerche: [fino al 22/11/2026](./compiti/2026-11-29-ricerche.md), [23/11/2026](./compiti/2026-11-30-ricerche.md), [24/11/2026](./compiti/2026-12-01-ricerche.md) e [25/11/2026](./compiti/2026-12-02-ricerche.md).
