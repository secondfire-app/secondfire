---
title: Koala nuovo
description: Come è fatto il Koala nuovo, su quali rami sta, e come si prova.
tags:
  - koala-nuovo
  - prova
updated_at: 2026-12-11T04:30:00Z
---
# Koala nuovo

Dal 7/12/2026 Koala Team in prova è una copia pulita dell'originale, non un'altra unione sul fork di oggi. Le decisioni stanno in [decisioni](./decisioni.md). Lo stato aggiornato è nella wiki locale (Open Knowledge).

## Come è fatto

L'originale resta intero nel codice. Sopra ci sono le regole nostre: livelli dei documenti, modelli concessi alla persona e all'agente, ospite nello spazio assegnato, commercialista nella sola pratica invitata. Le funzioni che parlano con l'esterno non sono tolte dal codice: si accendono o si spengono dalla configurazione dell'installazione (`apps/koala-pilot/deployment.sh` sul ramo). È la strada A dell'8/12. Dal 10/12 sul server di prova modelli e computer sono accesi come nell'originale (vedi sotto); posta, messaggistica, voce dei fornitori e Johnny restano spenti.

Dal 10/12 valgono due regole dell'owner per il codice ([decisioni](./decisioni.md)):

- ogni funzione nostra sta in file e moduli nostri; nei file dell'originale solo agganci di poche righe, perché gli aggiornamenti restino facili;
- nel codice tutto è in inglese (documenti, mappa, commenti, identificativi); l'italiano resta solo nei testi che legge l'utente (catalogo italiano, Guida).

La mappa `docs/koala/MAP.md` elenca ogni funzione nostra, i file dell'originale che tocca e le prove. Il controllo `pnpm koala:check-map` (o `node scripts/koala/check-map.mjs`) verifica che ogni modifica nei file dell'originale sia segnata. L'11/12 dice: 248 file dell'originale toccati, 963 segni, 12 eccezioni. Le traduzioni italiane nostre stanno in cataloghi nostri, uniti a quelli dell'originale al momento della costruzione: i cataloghi dell'originale restano identici a monte.

Il Koala di oggi, commit `f28c3ee2b` del 5/12, non si tocca: è il riferimento. Il ramo `main` di questo repository resta impianto, wiki, design e piano. Il codice del Koala nuovo non è su `main`.

## Dove sta il codice

| Ramo | A che serve | Commit |
| --- | --- | --- |
| `koala-nuovo/pilota` | Prima copia e gruppi del 7/12 | `40fdaef597` (8/12) |
| `koala-nuovo/unione-1` | Unioni e giri fino ai pacchetti telefono | `78c3365f72` (8/12) |
| `koala-nuovo/unione-2` | Il ramo che va avanti: originale all'ultima versione, separazione, memoria con Arkbrain | testa locale `cbfd8640c2` (11/12); sul server `3e87a9829f` (dal 10/12 sera) |

I due checkout sul Mac sono `koala-nuovo-pilota` (unione-1) e `koala-nuovo-guida` (unione-2). I documenti stanno sul ramo, in inglese, nella cartella `docs/koala/`:

- `MAP.md` — mappa delle funzioni nostre, agganci, prove.
- `CUTOVER.md` — installare, accendere una funzione, tornare indietro.
- `PRODUCT-CHECK.md` — prova a mano con dati inventati (Studio Acero).
- `PHONES.md` — iPhone con account Apple gratuito e APK Android.
- `PRESET.md` — che cosa è acceso e che cosa è spento nel preset.
- `LOCAL-DATABASE.md` — database di prova locale per le prove PostgreSQL.
- `UPSTREAM` — l'ultima versione dell'originale unita.

Dal 10/12 i vecchi rapporti in italiano di `docs/koala-nuovo/` (rapporti dei giri, strada A, misura, agganci) non sono più nel repository: stanno negli artefatti, cartella `docs-koala-nuovo-archivio`. Le lezioni che li citano come fonte si leggono lì. L'indagine del 7/12 sulla separazione sta in `artifacts/koala-manager/separazione-modifiche/`; i rapporti della separazione del 10/12 in `artifacts/koala-manager/differenze-originale/`.

## Aggiornamenti dall'originale

Dal 9/12 il ramo segue sempre l'ultima versione dell'originale ([decisioni](./decisioni.md)). Ogni notte alle 00:30 un controllo automatico guarda se l'originale ha commit nuovi; l'unione la fanno i worker sul ramo, con una rilettura di un'altra famiglia. Installare sul server resta un sì dell'owner. Unioni fatte:

- v0.23.0 il 9/12 (80 commit, `d8a1bde2b5`);
- fino a `9da791ff06` il 10/12 (20 commit, `a14f9b55df`, 7 file in conflitto);
- v0.24.0 e v0.25.0 l'11/12 (80 commit, fino a `bf9e90ffae`; unione `1d0644e9ec`, 13 conflitti, riletta da Grok). Toccano le nostre regole due novità: la condivisione di un bot come modello, rifiutata agli ospiti; il pulsante «Aggiorna il server» per chi installa da sé, spento dalla configurazione perché scaricherebbe le immagini dell'originale.

## Separazione dall'originale

Dal 10/12 una serie di giri sposta le nostre funzioni fuori dai file dell'originale ([decisioni](./decisioni.md)); ogni giro è riletto da un'altra famiglia e misurato con il controllo della mappa:

- giro 1: strumenti dell'ospite, modello aziendale e controlli della memoria in moduli nostri; mappa e documenti tradotti in inglese;
- giro 2: un buco vero chiuso, un ospite poteva creare, cambiare e cancellare competenze (anche chiedendolo all'agente, da un indirizzo, con un plugin, importando un agente o portandole da un'altra sua azienda); ora non può, e una prova controlla che ogni azione nuova dell'originale su memoria, appunti e competenze sia classificata;
- giro 3: traduzioni italiane in cataloghi nostri, con un controllo che avvisa quando l'originale cambia un testo che abbiamo tradotto noi;
- giro 4: voce solo sul dispositivo in file nostri, schermata chat del telefono più vicina all'originale, «Competenze» e «Nuova skill» nascoste all'ospite.

## Computer dei bot

Dal 10/12 i computer funzionano come nell'originale: un computer di squadra per spazio, condiviso dai bot dello spazio, ognuno con il suo schermo. In più c'è la scelta nostra «Computer dei bot nuovi»: chi gestisce l'azienda o lo spazio sceglie se i bot nuovi partono con il computer di squadra o con un computer privato. Lo spazio vince sull'azienda; quando si cambia tipo a un bot che esiste c'è un avviso sui file; i computer privati hanno un limite. Le preferenze stanno in una tabella nostra.

## Memoria

La memoria di base funziona come nell'originale, con organizzazione, spazi e più utenti. Arkbrain, un prodotto nostro a parte, si collega come memoria esterna: con il collegamento acceso note dei bot, fogli e regole vanno lì; chat, allegati e pratiche restano in Koala. Le decisioni del 9/12 sono in [decisioni](./decisioni.md).

Il passo 2, la memoria senza Arkbrain, è sul server dal 10/12:

- senza Arkbrain restano gli appunti dei bot e la pagina Memoria è nascosta;
- chi lascia l'azienda perde i dati personali e riceve una ricevuta con il nome dello spazio; fogli e regole condivisi restano senza il suo nome;
- l'ospite non legge né cambia la memoria dello spazio, i ticket e le istruzioni dei bot dello spazio; il resto dell'originale gli resta aperto, e può modificare i bot che ha creato lui;
- i segreti si tolgono dai testi che escono, e il Riservato non entra nei riassunti.

I passi con Arkbrain seguono le consegne di Arkbrain (1a persone e confini, 1b documenti, 1c pulizie e uscite, 1d in arrivo):

- passo 3 (10/12, sul server spento): luogo del modello, persone, ruoli e stati sincronizzati con Arkbrain. Per ora nessun bot si presenta «in casa» (tetto di livello 2 per tutti), finché il turno non sa il livello dei risultati;
- passo 4a (10/12, sul ramo): note, archivio e Memoria Koala vanno su Arkbrain quando l'azienda è collegata, senza ripieghi locali; un risultato di livello 3 rende Riservata la chat;
- passo 4b (11/12, sul ramo): riemissione delle chiavi delle persone, semina dei nuovi spazi, eventi dalla chat, pulizie e uscite;
- passo 4c (in costruzione): migrazione dalla memoria di base ad Arkbrain a lotti con archivio cifrato, ritorno alla base, scollegamento.

All'uscita da uno spazio oggi i documenti personali in Arkbrain vengono archiviati; la cancellazione vera arriva con la consegna 1d. Le prove PostgreSQL girano con un proprietario del database non superuser, come in produzione, e le prove d'integrazione usano un Arkbrain vero con Studio Acero.

## Chat Riservate

Nelle chat Riservate chiamate e dettatura dal telefono usano sempre e solo il riconoscimento del dispositivo (dal 10/12). Su Android, se manca solo la lingua scaricata, l'avviso dice di scaricarla e dove.

Dal passo 4a (sul ramo, non ancora sul server) nessun testo di una chat Riservata esce dalla chat: notifiche, avvisi sul telefono (anche Live Activities), notifiche del browser e dell'app per computer, anteprime negli elenchi, risposte delle modifiche ai gruppi e chiamate usano solo un testo generico. La chiamata squilla ancora, ma motivo e prima frase restano nella chat. Le chat Riservate non si esportano né si scaricano.

## Come si prova

I passi sul Mac, sul server di prova e sui telefoni stanno in [Come si prova](./come-si-prova.md). Sul server l'indirizzo è https://test.koalamanager.com. Solo dati inventati. L'azienda di prova si chiama Studio Acero.

Dal 10/12 sera sul server c'è `3e87a9829f`: originale fino al 10/12, memoria senza Arkbrain, passo 3 (Arkbrain presente e spento), computer privato dei bot, separazione giri 1-3, modelli e computer come l'originale. Sul Mac il ramo è più avanti, a `cbfd8640c2`; installare `51a9de9855` (giro 4, passo 4a e originale v0.25.0) aspetta il sì dell'owner.

La voce, in tre punti da non mescolare:

- Nel browser, sul telefono e nell'app per computer ci sono il microfono per dettare e la cornetta per chiamare il bot (`PHONE_CALLS_ENABLED` acceso nel preset).
- Nelle chat Riservate, o non ancora classificate, dettatura e chiamata al bot usano solo il riconoscimento del dispositivo. Se il dispositivo non ci riesce, il microfono resta spento con un avviso. Limite: se il microfono è già aperto quando la chat diventa Riservata, la frase in corso può ancora uscire.
- «Leggi ad alta voce» usa la voce del server se c'è un fornitore, altrimenti la voce del browser; nelle chat Riservate solo voci che restano sul computer.

Un turno di prova usa il modello finto locale, finché l'owner non collega un modello vero da Impostazioni → Modelli.
