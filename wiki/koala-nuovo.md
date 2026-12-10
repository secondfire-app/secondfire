---
title: Koala nuovo
description: Come è fatto il Koala nuovo, su quali rami sta, e come si prova.
tags:
  - koala-nuovo
  - prova
updated_at: 2026-12-10T03:40:00Z
---
# Koala nuovo

Dal 7/12/2026 Koala Team in prova è una copia pulita dell'originale, non un'altra unione sul fork di oggi. Le decisioni stanno in [decisioni](./decisioni.md). Lo stato aggiornato è nella wiki locale (Open Knowledge).

## Come è fatto

L'originale resta intero nel codice. Sopra ci sono le regole nostre: livelli dei documenti, modelli concessi alla persona e all'agente, ospite nello spazio assegnato, commercialista nella sola pratica invitata. Le funzioni che parlano con l'esterno (fornitori di modelli, computer, agenti ospitati, posta, messaggistica, MCP, memoria esterna, voce dei fornitori, telefonate, pagamenti) non sono tolte dal codice. Nel preset di prova sono spente, in `apps/koala-pilot/deployment.sh` sul ramo. Si riaccendono dalla configurazione, quando l'owner sceglie fornitore e costo. È la strada A dell'8/12.

Il Koala di oggi, commit `f28c3ee2b` del 5/12, non si tocca: è il riferimento. Il ramo `main` di questo repository resta impianto, wiki, design e piano. Il codice del Koala nuovo non è su `main`.

## Dove sta il codice

| Ramo | A che serve | Commit visto l'8/12 |
| --- | --- | --- |
| `koala-nuovo/pilota` | Prima copia e gruppi del 7/12 | `40fdaef597` |
| `koala-nuovo/unione-1` | Unioni e giri fino ai pacchetti telefono | `78c3365f72` |
| `koala-nuovo/unione-2` | Guida, strada A, voce nuova, originale v0.23.0 e oltre, memoria di base | testa locale `83c2e1970c` (10/12); sul server `480d5139cb` (dal 9/12 sera) |

I due checkout sul Mac sono `koala-nuovo-pilota` (unione-1) e `koala-nuovo-guida` (unione-2). I rapporti stanno sul ramo, nella cartella `docs/koala-nuovo/`, non in questo checkout.

Pagine da leggere su `koala-nuovo/unione-2`:

- `rapporto-finale.md` — collaudo della prima unione e che cosa restava.
- `rapporto-giro1.md` … `rapporto-giro6.md` — giri dal telefono ai pacchetti.
- `rapporto-strada-a.md` — originale nel codice, preset spento.
- `passaggio.md` — installare, accendere una funzione, tornare indietro.
- `guida-prova.md` — prova a mano con dati inventati.
- `telefoni.md` — iPhone con account Apple gratuito e APK Android.
- `inventario-originale.md` — che cosa è acceso e che cosa è spento nel preset.
- `agganci.md` — file dell'originale toccati.
- `misura.md` — quanti conflitti fa un aggiornamento.

L'indagine del 7/12 sulla separazione sta in `artifacts/koala-manager/separazione-modifiche/`.

## Aggiornamenti dall'originale

Dal 9/12 il ramo segue sempre l'ultima versione dell'originale ([decisioni](./decisioni.md)). Ogni notte alle 00:30 un controllo automatico guarda se l'originale ha commit nuovi; l'unione la fanno i worker sul ramo, con una rilettura di un'altra famiglia. Installare sul server resta un sì dell'owner. Unioni fatte: v0.23.0 il 9/12 (80 commit, `d8a1bde2b5`), fino a `9da791ff06` il 10/12 (20 commit, `a14f9b55df`, 7 file in conflitto).

## Memoria

La memoria di base funziona come nell'originale, con organizzazione, spazi e più utenti. Arkbrain, un prodotto nostro a parte, si potrà collegare come memoria esterna: con il collegamento acceso note dei bot, fogli e regole vanno lì; chat, allegati e pratiche restano in Koala. Le decisioni del 9/12 sono in [decisioni](./decisioni.md).

Il passo 2, la memoria senza Arkbrain, è sul Mac da `5115dba132` a `83c2e1970c`, riletto da Claude dopo ogni correzione:

- senza Arkbrain restano gli appunti dei bot e la pagina Memoria è nascosta;
- chi lascia l'azienda perde i dati personali e riceve una ricevuta con il nome dello spazio; fogli e regole condivisi restano senza il suo nome;
- l'ospite non legge né cambia la memoria dello spazio, i ticket e le istruzioni dei bot dello spazio; il resto dell'originale gli resta aperto, e può modificare i bot che ha creato lui;
- i segreti si tolgono dai testi che escono, e il Riservato non entra nei riassunti.

Le prove PostgreSQL girano con un proprietario del database non superuser, come in produzione. I passi 3 e 4 (memoria in Arkbrain) aspettano le consegne di Arkbrain.

## Chat Riservate sul telefono

Dal 10/12 sul Mac (`41d9edb05c`, `c5fb6fd584`): nelle chat Riservate chiamate e dettatura dal telefono usano sempre e solo il riconoscimento del dispositivo. Su Android, se manca solo la lingua scaricata, l'avviso dice di scaricarla e dove, invece di dire che il telefono non supporta la voce.

## Come si prova

I passi sul Mac, sul server di prova e sui telefoni stanno in [Come si prova](./come-si-prova.md). Sul server l'indirizzo è https://test.koalamanager.com. Solo dati inventati. L'azienda di prova dei rapporti si chiama Studio Acero.

Dal 9/12 sera sul server c'è `480d5139cb`: strada A, voce nuova, originale fino alla v0.23.0 e i difetti della prova a mano corretti. Le app nuove dell'originale (Mail, Calendar, Collections) sono spente dalla configurazione. Sul Mac il ramo è più avanti, a `83c2e1970c` (vedi sotto); installarlo sul server aspetta il sì dell'owner. La voce, in tre punti da non mescolare:

- Nel browser, sul telefono e nell'app per computer ci sono il microfono per dettare e la cornetta per chiamare il bot (`PHONE_CALLS_ENABLED` acceso nel preset).
- Nelle chat Riservate, o non ancora classificate, dettatura e chiamata al bot usano solo il riconoscimento del dispositivo. Se il dispositivo non ci riesce, il microfono resta spento con un avviso. Il server rifiuta le richieste vocali che non dicono a quale chat appartengono. Limite: se il microfono è già aperto quando la chat diventa Riservata, la frase in corso può ancora uscire.
- «Leggi ad alta voce» usa la voce del server se c'è un fornitore, altrimenti la voce del browser; nelle chat Riservate solo voci che restano sul computer. Fuori dal preset di Koala restano i percorsi dell'originale.

Computer, posta, messaggistica, fornitori esterni, voce dei fornitori e Johnny nel preset sono spenti. Un turno di prova usa il modello finto locale, non un fornitore vero.
