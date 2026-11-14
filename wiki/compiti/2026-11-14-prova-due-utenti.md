---
title: Prova a due utenti con agenti condivisi e memoria
description: "Scheda del 14/11/2026: copia di Koala accesa sul Mac dell'owner, due account, agente Legale, memoria OpenKnowledge, che cosa è stato provato dal vivo e che cosa resta aperto."
tags:
  - compito
---
# Prova a due utenti con agenti condivisi e memoria

Richiesta dell'owner del 14/11/2026, con le sue parole nel [diario](../log.md): lui e il socio in una chat condivisa che resta salvata, più agenti ognuno con identità e addestramento propri, ognuno con il proprio abbonamento, memoria degli agenti con OpenKnowledge. Stato di oggi: [Stato](../STATO.md).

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

- Il secondo utente non ha un abbonamento collegato: non può scrivere, e non è provato che il suo server della memoria valga su un agente creato dal primo. Nel codice un server si assegna a un agente solo se l'agente è di chi assegna (`apps/api/src/routes/mcp.ts:339-359`); al secondo utente è stato dato «tutti gli agenti».
- Server MCP, skill e connessioni sono della persona e non dell'azienda: una memoria comune per tutti richiede una modifica al prodotto.
- Ogni strumento della memoria chiede un'approvazione la prima volta, a ogni persona.
- Al primo accesso il secondo utente entra nel suo spazio personale e deve scegliere lo spazio comune.
- Senza l'immagine del computer (`SANDBOX_PROVIDER=none`) gli agenti non hanno una cartella propria.
- Non provati: accesso con Grok, chat di gruppo con più agenti, il ricordo dopo molti giorni.
- L'indirizzo web è provvisorio e cambia a ogni riavvio del tunnel; quello definitivo richiede l'autorizzazione dell'owner sul suo conto Cloudflare o un server a pagamento.

## Elenco dei fornitori limitato

Richiesta dell'owner: lasciare solo gli abbonamenti. Un costruttore Codex ha fatto la variabile `KOALA_MODEL_PROVIDERS` (commit `474f4c944`, non nel ramo pubblicato). La rilettura indipendente ha trovato quattro difetti medi, rimandati al costruttore:

1. lo strumento con cui un agente sceglie il modello offre e imposta fornitori non ammessi (`packages/adapters/src/model-choice.ts:22-35`, `own-bot-settings.ts:59,232`, `fleet-tools.ts:271`);
2. il modello del server e i modelli gestiti spariscono dalle scelte e dalla convalida dei ruoli (`apps/api/src/routes/context.ts:140-145,263-271,332-355`);
3. credenziali salvate di un fornitore non ammesso vengono ancora mandate al fornitore nelle sonde fuori dalle esecuzioni (`pi-live-catalog.ts:251`, `pi-codex-catalog.ts:410`, `plan-limits.ts:215`);
4. il messaggio nuovo è scritto in italiano come testo di origine, con l'inglese fisso nel codice (`packages/contracts/src/model-connections.ts:365-367`, `packages/i18n/src/run-error.ts:29-32`).

## Accesso con abbonamento Claude

Chiesto dall'owner, che se ne è assunto la responsabilità. La chat orchestratrice non l'ha costruito né delegato; l'owner l'ha affidato a una chat Codex aperta da lui (PR 5 sul ramo del fork). Quella parte non è provata né riletta da chi guida. Le parole dell'owner e la posizione della chat sono nel [diario](../log.md).

## Errori di chi guida in questa giornata

- Un incarico lanciato con il semaforo rosso, perché prenotazione e lancio erano nello stesso comando.
- Attese finte: un ciclo di `curl` verso una porta chiusa torna subito, quindi alcune letture sono state fatte dopo pochi secondi invece che dopo minuti. Per aspettare davvero: `curl --retry N --retry-delay S --retry-connrefused`.
- Il modello locale da 8 GB ha portato la memoria del Mac al rosso mentre ospitava la copia dell'owner.
- Dati di prova lasciati nel prodotto dell'owner finché non li ha fatti cancellare lui.
