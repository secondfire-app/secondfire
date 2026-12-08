---
title: Koala nuovo
description: Come è fatto il Koala nuovo, su quali rami sta, e come si prova.
tags:
  - koala-nuovo
  - prova
updated_at: 2026-12-08T12:10:00Z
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
| `koala-nuovo/unione-2` | Guida, strada A, giro 6 | testa locale `5200a97c39` |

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

## Come si prova

I passi sul Mac, sul server di prova e sui telefoni stanno in [Come si prova](./come-si-prova.md). Sul server l'indirizzo è https://test.koalamanager.com. Solo dati inventati. L'azienda di prova dei rapporti si chiama Studio Acero.

Tre cose sulla voce, da non mescolare. La dettatura e la lettura del telefono o del browser sono accese e sono già sul server, commit `db7147f011`. La correzione locale della voce nei fili Riservati è il commit `7715cc84f6`, solo sul Mac, dentro la testa `5200a97c39`. Il commit acceso sul server resta `db7147f011`. Computer, posta, messaggistica, fornitori esterni, telefonate e Johnny nel preset sono spenti. Un turno di prova usa il modello finto locale, non un fornitore vero.
