---
title: Come si prova
description: Prove del Koala nuovo sul Mac, sul server di prova e sui telefoni, con dati inventati.
tags:
  - prova
  - koala-nuovo
updated_at: 2026-12-08T12:10:00Z
---
# Come si prova

Tre prove: sul Mac, sul server di prova, sui telefoni. I clic e i comandi interi stanno sul ramo `koala-nuovo/unione-2`, nei file `docs/koala-nuovo/guida-prova.md`, `passaggio.md` e `telefoni.md`. Qui c'è che cosa deve riuscire. Solo dati inventati. Le password non vanno nel repository. Le iscrizioni restano chiuse.

Come è fatto il prodotto: [Koala nuovo](./koala-nuovo.md). Decisioni: [decisioni](./decisioni.md). Che cosa manca: lo stato aggiornato è nella wiki locale (Open Knowledge).

Oggi sul server, commit annotato `db7147f011`: modello finto, Johnny spento, servizi esterni spenti, niente strada A. Sul telefono dettatura e lettura sono del dispositivo; nel browser la dettatura è del browser, mentre la lettura ad alta voce passa dal servizio vocale del server e quindi segue i fornitori della voce, oggi spenti. Pronto solo sul Mac, ramo `koala-nuovo/unione-2`, testa locale `5200a97c39`: strada A, l'interruttore degli abbonamenti personali e la correzione locale della voce nei fili Riservati (`7715cc84f6`). Quella correzione non è nel commit del server. I passi del ramo non sono un controllo del server finché l'installazione di quel commit non è attestata.

## Prima

Serve il via dell'owner per l'host e per la finestra. Si annota il commit. Si parte da un checkout pulito del ramo. Il preset è `apps/koala-pilot/deployment.sh`. Il file di ambiente sta fuori dal repository. Le funzioni esterne restano spente finché l'owner non sceglie fornitore e costo. Il modello di prova è finto e resta sul computer del server.

Prima di ogni build servono almeno 15 GB liberi. Una build alla volta.

## Sul Mac

Sul Mac si costruisce l'immagine e si accende lo stack locale: PostgreSQL 18 nel container, migrazioni, API, worker, web e Caddy. Servono Docker con rete isolata, BuildKit, Compose che capisce `!reset` e `!override`, e Node. I comandi sono in `passaggio.md`.

Poi si ripetono nel browser gli stessi controlli del server. L'app desktop firmata, con Developer ID e notarizzazione, è una decisione ancora aperta. L'account Apple in uso per i telefoni è quello gratuito.

Per tornare indietro si spegne il candidato senza cancellare i volumi e si riaccende la configurazione precedente. Se il candidato ha già migrato il database, si segue il ritorno descritto in `passaggio.md`. I dati del Koala di oggi non si copiano in questa prova.

## Sul server di prova

L'8/12 il Koala nuovo è su `sandbox-eu-01`, all'indirizzo https://test.koalamanager.com. Il vecchio è spento e i suoi dati restano. La nota delle 09:00 indica il commit `db7147f011`. La guida e la strada A stanno sulla testa locale `5200a97c39` del ramo `koala-nuovo/unione-2`, successiva a quella nota. La correzione della voce nei fili Riservati è `7715cc84f6`, solo sul Mac. Prima di una prova nuova si controlla quale commit è acceso.

L'azienda di prova è Studio Acero. La titolare è Nora, il membro è Ada, l'ospite è Ivo, la commercialista è Elena. Per cambiare persona si usa una finestra in incognito. Il primo account lo crea l'operatore con il comando dell'originale nel container API. La password ha almeno 16 caratteri. Con la posta spenta e le iscrizioni chiuse il server non crea account pubblici e non manda link di recupero.

Controlli, nell'ordine della guida:

1. Accesso con email e password. Uno sconosciuto vede solo il modulo di login.
2. Nuova organizzazione Studio Acero. Due spazi, Interno Acero e Area ospiti. Un messaggio di uno spazio non compare nell'altro.
3. Ada entra come membro e viene invitata in Interno Acero. Ivo entra solo in Area ospiti, senza diventare membro. Elena resta fuori da azienda e spazi.
4. Due bot, Cedro e Olmo. La concessione del modello finto `cedro` vale per Ada e per Cedro. Ada riceve la frase fissa di prova. Olmo, senza concessione, viene rifiutato e il modello non viene chiamato. Serve il candidato nuovo, testa locale `5200a97c39` di `koala-nuovo/unione-2`: non c'è sul server, che ha il commit annotato `db7147f011`. Il collaudo di questo passo è sul Mac, con Chromium e lo stack isolato.
5. Citazione in chat e gruppo con almeno due bot. Il giudice automatico è spento. La chat privata del bot tiene testo e bozza separati tra Nora e Ada. Il computer del bot e la messaggistica restano spenti.
6. Una routine giornaliera si esegue subito e lascia la risposta finta in chat. Un file di testo inventato resta nello spazio giusto dopo il ricaricamento. Il modello finto non crea pagine.
7. Un file Riservato non parte verso il modello. Resta leggibile a chi ne ha diritto. Una destinazione fuori elenco viene rifiutata. Con le uscite chiuse non si dimostra una consegna esterna.
8. Progetto Bilancio Acero, una fonte di testo privata, squadra Conti Acero con Cedro coordinatore e Olmo nel ruolo Controllo. Serve il candidato nuovo, testa locale `5200a97c39` di `koala-nuovo/unione-2`: non c'è sul server, che ha il commit annotato `db7147f011`. Il collaudo di questo passo è sul Mac, con Chromium e lo stack isolato.
9. Pratica Chiusura Acero. La fonte privata entra. La fonte riservata no. Elena accetta l'invito e vede solo quella pratica. Ivo, non invitato, vede «Invito non disponibile.» Serve il candidato nuovo, testa locale `5200a97c39` di `koala-nuovo/unione-2`: non c'è sul server, che ha il commit annotato `db7147f011`. Il collaudo di questo passo è sul Mac, con Chromium e lo stack isolato.
10. Un foglio di memoria in Interno Acero si ritrova con la ricerca. Dallo spazio ospiti Ivo vede che la memoria è riservata allo spazio.
11. Il tema scuro resta dopo il ricaricamento. Naso, orecchie o pelo dell'agente restano. La Guida cerca un capitolo. Novità può essere vuota.
12. Officina, se Johnny è acceso: un tavolo e un messaggio. Il modello finto da solo arriva al messaggio. Per la risposta di Johnny servono prima l'account del revisore e il ponte; lo scenario separato usa anche un revisore finto. Oggi sul server Johnny è spento, quindi questo passo non si chiude.
13. Lingua, fuso e utilizzo. La Cassaforte resta vuota. I modelli esterni, la voce dei fornitori e i computer risultano spenti. Sul telefono dettatura e lettura sono del dispositivo; nel browser la dettatura è del browser, mentre la lettura ad alta voce passa dal servizio vocale del server e quindi segue i fornitori della voce, oggi spenti: vale già sul commit annotato `db7147f011`. Su iPhone il riconoscimento vocale può passare da Apple, e questo non significa che resti offline. La correzione locale della voce nei fili Riservati (`7715cc84f6`) sta solo sul Mac, nella testa `5200a97c39`, e non è nel commit del server.
14. Solo sulla testa locale `5200a97c39` del ramo `koala-nuovo/unione-2` (strada A), non sul commit `db7147f011` acceso sul server: Labs, bacheca e messaggi brevi, si aprono. Non si aggiungono credenziali vere. Se l'operatore ha acceso una connessione personale di prova, spegnere «Abbonamenti e chiavi personali» ferma quel modello. Un allegato Riservato non arriva al modello né a uno strumento. L'installazione di questo passo sul server non è attestata.

Una prova già fatta con Chromium, quattro sessioni e il modello finto, è arrivata dall'accesso fino al tavolo di Officina. Restano la consegna verso un servizio vero, le azioni di un modello vero, il ripristino delle revisioni e i telefoni fisici.

## Sui telefoni

I pacchetti del giro 6 sono costruiti. Non risultano provati su un iPhone o un Android fisico. La firma iOS e l'installazione restano da fare. L'account Apple è quello gratuito: il profilo personale dura 7 giorni e si rinnova collegando di nuovo il telefono.

L'app punta a https://test.koalamanager.com e si costruisce con `EXPO_PUBLIC_KOALA_PILOT=1`. Sul Mac servono Node `^24.15.0` oppure `>=26.0.0`, e pnpm `12.18.0`. Scrivere solo «Node 24» ammette versioni troppo vecchie.

iPhone. Nel checkout preparato `koala-nuovo-guida` si apre `apps/mobile/ios/KoalaTeam.xcworkspace`. Lo workspace c'è in quella copia, ma non è tracciato da Git. Da una copia pulita si rigenera come descritto in `telefoni.md`. In Xcode si entra con l'Apple ID, si firma in automatico con il Personal Team e si lancia in Release sull'iPhone collegato col cavo. Il bundle della copia preparata è `com.koalamanager.team.pilot`. Se si rigenera il progetto, si sceglie un identificatore proprio e si tolgono le capacità che il profilo gratuito non copre: notifiche push, gruppi di app, domini associati e Sign in with Apple. I passi sono in `telefoni.md`.

Android. Due file hanno lo stesso nome `koala-team-arm64.apk`, pacchetto `com.koalamanager.team`, firma di debug. Per la prova dei telefoni si cerca quello del giro 6, negli artefatti della separazione. Quello ricostruito in strada A sta nella cartella artefatti `strada-a` (`rapporto-strada-a.md` sul ramo) e non va scambiato con il primo. Si controlla il riassunto SHA-256, si copia sul telefono e si installa. Un'app vecchia con lo stesso nome e un'altra firma va tolta prima.

Prima di consegnare un pacchetto si lancia `python3 apps/koala-pilot/check-mobile-package.py` sul file APK o sulla cartella `KoalaTeam.app`.

Sui due telefoni l'owner controlla accesso, cambio di spazio, ruoli, pratica condivisa con una risposta, Memoria, Aspetto, dettatura e lettura del dispositivo; nel browser la dettatura (la lettura ad alta voce del browser passa dal servizio vocale del server). Su iPhone il riconoscimento può passare da Apple: non è una prova offline. La voce dei fornitori resta spenta. Annota modello del telefono, versione del sistema, commit e esito di ogni passo.

## Che cosa non chiude il passaggio

Fornitori veri e Koala Gateway. Telefoni fisici. Johnny acceso. App desktop firmata. Un trasferimento dei dati del Koala di oggi chiede una decisione a parte e una prova su dati inventati.
