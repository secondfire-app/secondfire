---
title: Prova a due utenti con agenti condivisi e memoria
description: "Scheda del 14/11/2026: copia di Koala accesa sul Mac dell'owner, due account, agente Legale, memoria OpenKnowledge, che cosa è stato provato dal vivo e che cosa resta aperto."
tags:
  - compito
---
# Prova a due utenti con agenti condivisi e memoria

Richiesta dell'owner del 14/11/2026, con le sue parole nel [diario](../log.md): lui e il socio in una chat condivisa che resta salvata, più agenti ognuno con identità e addestramento propri, ognuno con il proprio abbonamento, memoria degli agenti con OpenKnowledge. Stato di oggi: [Stato](2026-11-29-stato-fino-al-29-11.md).

## Che cosa c'era già nel prodotto

Verificato nel codice del fork prima di costruire: invito di una persona nello spazio con un link, agenti e chat visti da tutti i membri dello spazio con il nome di chi scrive, chat di gruppo da 2 a 10 agenti, istruzioni e memoria interna proprie di ogni agente, connessione al modello della persona che scrive (paga chi scrive). Nulla di questo è stato costruito oggi.

## Che cosa è stato fatto

- Copia del prodotto accesa sul Mac dell'owner in uno spazio di lavoro dal nome chiaro, con i segreti in una cartella fuori dallo spazio e tre schede di Orca segnate «non chiudere» (prodotto, memoria degli agenti, indirizzo web).
- Due account creati con lo strumento del prodotto (`apps/api/src/cli/bootstrap-owner.ts`), iscrizioni chiuse, il secondo messo nello spazio del primo con le funzioni di invito del prodotto. Spazio comune rinominato «Koala Manager».
- Indirizzo web provvisorio con un tunnel Cloudflare senza conto, perché l'owner era fuori e non poteva autorizzare il suo conto. Provato da fuori: pagina e accesso rispondono, un estraneo non riesce a iscriversi, i file dei segreti non sono leggibili. È il server di sviluppo esposto a internet: solo dati inventati.
- Agente «Legale» creato nello spazio comune, con istruzioni in italiano: che cosa fa, che non è un avvocato, come usare la memoria e la pagina delle lezioni.
- Memoria degli agenti: una base OpenKnowledge a parte, una cartella per agente, servita in locale come server MCP e aggiunta al prodotto per le due persone (`MCP_ALLOW_PRIVATE_ENDPOINT=true`).

## Che cosa è stato provato dal vivo

Con un modello locale piccolo (Ollama, circa 13 minuti a risposta) e poi con l'abbonamento ChatGPT dell'owner, collegato da lui con un codice dal telefono:

- un messaggio del primo utente è letto dal secondo con il nome dell'autore, e le risposte dell'agente le vedono entrambi;
- l'agente risponde con il modello vero in meno di un minuto;
- l'agente rilegge la pagina delle lezioni prima di lavorare, crea una pagina nella memoria OpenKnowledge (titolo, descrizione, chi l'ha detto, data) e la rilegge;
- a una domanda su un fatto scritto solo nella memoria, mai detto in chat, risponde giusto, cita la pagina e avvisa che il dato è di prova;
- i contenuti nella banca dati sono cifrati.

Con il modello locale piccolo l'agente aveva usato la memoria interna del prodotto e non OpenKnowledge, pur dicendo il contrario: era il modello, non il collegamento.

A prova finita, su richiesta dell'owner, la chat di prova, la nota interna dell'agente e le due pagine inventate della memoria sono state cancellate.

## Che cosa resta aperto

- Provato dopo, con l'abbonamento dell'owner collegato per pochi minuti all'account del secondo utente e poi scollegato: il secondo utente dà una regola all'agente creato dal primo; l'agente la scrive nella pagina delle lezioni della memoria con il suo server (impostato su «tutti gli agenti», che vale anche per gli agenti degli altri: `packages/adapters/src/mcp-connector.ts`, `authorizedTools`); a chat svuotata il primo utente chiede una lettera di sollecito e l'agente applica la regola (10 giorni, firma indicata). Modello e sforzo scelti dalla persona si salvano per persona (`user_model_role_choices`) e l'esecuzione usa il modello scelto. Per assegnare un server a un solo agente invece serve che l'agente sia di chi assegna (`apps/api/src/routes/mcp.ts:339-359`).
- Il secondo utente deve collegare un abbonamento suo per poter scrivere: è un passo suo. Requisito dell'owner: ogni persona collega i propri abbonamenti (Claude, Grok, ChatGPT) e sceglie da sé modello e sforzo.
- Server MCP, skill e connessioni sono della persona e non dell'azienda: il 15/11 è entrata nel fork anche la memoria condivisa dello spazio.
- Ogni strumento della memoria chiede un'approvazione la prima volta, a ogni persona.
- Il prodotto ricorda l'ultimo spazio usato: dopo la prova un accesso nuovo del secondo utente entra nello spazio comune (verificato). Il suo spazio personale vuoto esiste ancora.
- Senza l'immagine del computer (`SANDBOX_PROVIDER=none`) gli agenti non hanno una cartella propria.
- Non provati: accesso con Grok, chat di gruppo con più agenti, il ricordo dopo molti giorni.
- L'indirizzo web è provvisorio e cambia a ogni riavvio del tunnel; quello definitivo richiede l'autorizzazione dell'owner sul suo conto Cloudflare o un server a pagamento.

## Elenco dei fornitori limitato

Richiesta dell'owner: lasciare solo gli abbonamenti. Un costruttore Codex `gpt-6-astra` ha fatto la variabile `KOALA_MODEL_PROVIDERS`. Chiuso il 14/11 nel ramo del fork a `3ecdc7bd4`, dopo cinque consegne (`474f4c944`, `70fb47332`, `92f94b7e8`, `efe87a37f` respinto, `3ecdc7bd4`), ognuna con prove rifatte da chi guida e una rilettura nuova. Prove finali: `check` 0, `lint` 0, Vitest 21.759 passate in ordine normale e mescolato, sei controlli dell'installatore a 0, aggiornatore 181 su 182 (`apt-security`, manca `dpkg` su macOS).

Nella versione del 14/11 lasciare vuota `KOALA_MODEL_PROVIDERS` manteneva il comportamento precedente. Nel fork del 26/11 una lista vuota blocca le chiamate ai modelli di risposta remoti, anche se i selettori possono mostrarli. Il 14/11 il filtro era supportato nelle installazioni che usavano solo connessioni personali. Per le altre configurazioni, la guida di quella versione (`docs/self-host-models.md` a `3ecdc7bd4`) elencava questi limiti: un agente il cui modello è sul fornitore del server non si rinomina a crediti spenti; modello delle approvazioni, modelli di riserva e modalità computer rifiutano una connessione personale non ammessa invece di ignorarla; due ricerche non filtrate (`ai-consent.ts`, `thread-image-admission.ts`).

Il commit `efe87a37f` è stato respinto: nel tentativo di unificare la regola fra salvataggio ed esecuzione permetteva a qualunque membro, a crediti spenti, di usare la chiave del server su qualunque modello a catalogo. Non è mai entrato nel ramo pubblicato né nella copia dell'owner.

Dallo stesso lavoro è uscita la correzione alla radice delle prove che dipendevano dall'ordine: una preparazione comune azzera la lingua di Lingui e lo stato di mobile, web e desktop prima di ogni file (`packages/testkit/src/pin-test-env.ts`, `packages/core/src/test-locale.ts`).

La prima rilettura aveva trovato quattro difetti medi, poi corretti:

1. lo strumento con cui un agente sceglie il modello offre e imposta fornitori non ammessi (`packages/adapters/src/model-choice.ts:22-35`, `own-bot-settings.ts:59,232`, `fleet-tools.ts:271`);
2. il modello del server e i modelli gestiti spariscono dalle scelte e dalla convalida dei ruoli (`apps/api/src/routes/context.ts:140-145,263-271,332-355`);
3. credenziali salvate di un fornitore non ammesso vengono ancora mandate al fornitore nelle sonde fuori dalle esecuzioni (`pi-live-catalog.ts:251`, `pi-codex-catalog.ts:410`, `plan-limits.ts:215`);
4. il messaggio nuovo è scritto in italiano come testo di origine, con l'inglese fisso nel codice (`packages/contracts/src/model-connections.ts:365-367`, `packages/i18n/src/run-error.ts:29-32`).

## Memoria e regole per ogni agente, non solo Legale

Richiesta dell'owner a fine giornata. Che cosa è stato provato e costruito:

- Le regole messe nella memoria comune dello spazio non bastano: il prodotto le presenta agli agenti come dati (`packages/adapters/src/memory-context.ts`), non come istruzioni.
- Costruite le **regole comuni dello spazio** (commit `3508e01c8` e `da9987e96`): documento `RULES.md` della memoria comune, che entra fra le istruzioni di ogni agente dello spazio, vecchio o nuovo. Lo scrive solo una persona membro, dalla schermata Memoria; nessuno strumento di un agente può crearlo o cambiarlo; un `RULES.md` preesistente scritto da un agente viene messo da parte. Limite 8 KB.
- Provato dal vivo che non basta ancora: con le sole regole un agente nuovo usava la memoria OpenKnowledge una volta su tre, e le altre sceglieva gli strumenti interni `remember` o `save_shared_memory`, o proponeva di cambiare le proprie istruzioni. Con quei due strumenti spenti la usava sempre.
- Costruita la variabile **`KOALA_DISABLED_BUILTIN_TOOLS`** (commit `fdc9487f9`): spegne gli strumenti interni indicati per ogni agente dell'installazione; nelle impostazioni dell'agente compaiono spenti e non modificabili.
- Prova finale nella copia dell'owner: agente nuovo con una riga di istruzioni e nessuna impostazione propria, messaggio in inglese con una regola e un dato; risposta in italiano, regola in `<cartella>/lezioni.md`, dato in una pagina della sua cartella.

Prove di chi guida a ogni consegna: `check`, `lint`, serie Vitest completa in ordine normale e mescolato, lettura del codice o rilettura indipendente. Unica prova fallita in tutta la serie: `linux-desktop.focus.test.ts` in un giro mescolato, nota come instabile, passata da sola tre volte su tre.

Resta aperto: un agente nuovo propone comunque, dopo la sua domanda di presentazione, di aggiornare le proprie istruzioni e chiede il permesso; gli aiutanti in sottofondo non ricevono le regole comuni; la sezione delle regole non ha un marcatore di fine.

## Dati veri nella copia di prova

Dalla sera del 14/11 l'owner e il socio usano la copia davvero (un agente e una chat loro, una pagina vera nella memoria). Chi guida l'ha scoperto durante una prova: non aveva toccato nulla di loro, ha aperto una volta quella pagina prima di capire che era vera, poi ha fatto una copia di sicurezza e ha smesso di leggere i testi. La copia resta un server di sviluppo esposto a internet con un indirizzo provvisorio: da portare su un server vero.

## Accesso con abbonamento Claude

Chiesto dall'owner, che se ne è assunto la responsabilità. La chat orchestratrice non l'ha costruito né delegato; l'owner l'ha affidato a una chat Codex aperta da lui (PR 5 sul ramo del fork). Quella parte non è provata né riletta da chi guida. Le parole dell'owner e la posizione della chat sono nel [diario](../log.md).

## Errori di chi guida in questa giornata

- Un incarico lanciato con il semaforo rosso, perché prenotazione e lancio erano nello stesso comando.
- Attese finte: un ciclo di `curl` verso una porta chiusa torna subito, quindi alcune letture sono state fatte dopo pochi secondi invece che dopo minuti. Per aspettare davvero: `curl --retry N --retry-delay S --retry-connrefused`.
- Il modello locale da 8 GB ha portato la memoria del Mac al rosso mentre ospitava la copia dell'owner.
- Dati di prova lasciati nel prodotto dell'owner finché non li ha fatti cancellare lui.
