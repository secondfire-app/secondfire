---
title: Come si prova
description: Prove del Koala nuovo sul Mac, sul server di prova e sui telefoni, con dati inventati.
tags:
  - prova
  - koala-nuovo
updated_at: 2026-12-10T03:40:00Z
---
# Come si prova

Tre prove: sul Mac, sul server di prova, sui telefoni. I clic e i comandi interi stanno sul ramo `koala-nuovo/unione-2`, nei file `docs/koala-nuovo/guida-prova.md`, `passaggio.md` e `telefoni.md`. Qui c'è che cosa deve riuscire. Solo dati inventati. Le password non vanno nel repository. Le iscrizioni restano chiuse.

Come è fatto il prodotto: [Koala nuovo](./koala-nuovo.md). Decisioni: [decisioni](./decisioni.md). Che cosa manca: lo stato aggiornato è nella wiki locale (Open Knowledge).

Dal 9/12 sera sul server c'è `480d5139cb` del ramo `koala-nuovo/unione-2`: strada A, interruttore degli abbonamenti personali, voce nuova, originale v0.23.0, modello finto, Johnny spento, fornitori esterni e app nuove dell'originale spenti. Sul Mac il ramo è a `83c2e1970c` (10/12): in più ci sono gli aggiornamenti dell'originale fino al 10/12, la memoria senza Arkbrain e le chiamate Riservate solo sul telefono. Non è ancora sul server.

Le prove nel browser le fa il bot da solo, sulla pagina che l'owner apre su Brave, e all'owner porta l'esito (decisione del 10/12 in [decisioni](./decisioni.md)).

## Prima

Serve il via dell'owner per l'host e per la finestra. Si annota il commit. Si parte da un checkout pulito del ramo. Il preset è `apps/koala-pilot/deployment.sh`. Il file di ambiente sta fuori dal repository. Le funzioni esterne restano spente finché l'owner non sceglie fornitore e costo. Il modello di prova è finto e resta sul computer del server.

Prima di ogni build servono almeno 15 GB liberi. Una build alla volta.

## Sul Mac

Sul Mac si costruisce l'immagine e si accende lo stack locale: PostgreSQL 18 nel container, migrazioni, API, worker, web e Caddy. Servono Docker con rete isolata, BuildKit, Compose che capisce `!reset` e `!override`, e Node. I comandi sono in `passaggio.md`.

Poi si ripetono nel browser gli stessi controlli del server. L'app desktop firmata, con Developer ID e notarizzazione, è una decisione ancora aperta. L'account Apple in uso per i telefoni è quello gratuito.

Per tornare indietro si spegne il candidato senza cancellare i volumi e si riaccende la configurazione precedente. Se il candidato ha già migrato il database, si segue il ritorno descritto in `passaggio.md`. I dati del Koala di oggi non si copiano in questa prova.

## Sul server di prova

Il Koala nuovo è su `sandbox-eu-01`, all'indirizzo https://test.koalamanager.com. Il vecchio è spento e i suoi dati restano. L'8/12 il server è passato da `db7147f011` a `c9426cd5f1` e poi a `d5c12daf2a`, con una copia di sicurezza e il ritorno indietro pronti a ogni passo. Il bot Server ha verificato `d5c12daf2a`: migrazioni, indice nuovo valido, API e worker senza uscita verso Internet, microfono e cornetta nel browser. Il 9/12 alle 20:32 il server è passato a `480d5139cb`, con migrazioni da 424 a 432; il ritorno a `d5c12daf2a` chiede anche il ripristino del database dalla copia. Prima di una prova nuova si controlla quale commit è acceso.

Dal 9/12 il tunnel del Koala usa http2 invece di QUIC: con QUIC metà delle richieste restava ferma da 2 a 30 secondi, anche con il server a riposo. Dopo molti accessi di fila il login risponde «Too many requests» per circa 15 minuti: è un limite dell'originale, si aspetta. Una chat rifiutata dopo una prova a mano può dipendere dallo stato lasciato dalla prova (un file Riservato nella chat, un bot senza concessione): si riprova in una chat nuova.

L'azienda di prova è Studio Acero. La titolare è Nora, il membro è Ada, l'ospite è Ivo, la commercialista è Elena. Per cambiare persona si usa una finestra in incognito. Il primo account lo crea l'operatore con il comando dell'originale nel container API. La password ha almeno 16 caratteri. Con la posta spenta e le iscrizioni chiuse il server non crea account pubblici e non manda link di recupero.

Controlli, nell'ordine della guida:

1. Accesso con email e password. Uno sconosciuto vede solo il modulo di login.
2. Nuova organizzazione Studio Acero. Due spazi, Interno Acero e Area ospiti. Un messaggio di uno spazio non compare nell'altro.
3. Ada entra come membro e viene invitata in Interno Acero. Ivo entra solo in Area ospiti, senza diventare membro. Elena resta fuori da azienda e spazi.
4. Due bot, Cedro e Olmo. La concessione del modello finto `cedro` vale per Ada e per Cedro. Ada riceve la frase fissa di prova. Olmo, senza concessione, viene rifiutato e il modello non viene chiamato. Il codice è sul server da `c9426cd5f1`; il collaudo completo del passo è stato fatto sul Mac, con Chromium e lo stack isolato.
5. Citazione in chat e gruppo con almeno due bot. Il giudice automatico è spento. La chat privata del bot tiene testo e bozza separati tra Nora e Ada. Il computer del bot e la messaggistica restano spenti.
6. Una routine giornaliera si esegue subito e lascia la risposta finta in chat. Un file di testo inventato resta nello spazio giusto dopo il ricaricamento. Il modello finto non crea pagine.
7. Un file Riservato non parte verso il modello. Resta leggibile a chi ne ha diritto. Una destinazione fuori elenco viene rifiutata. Con le uscite chiuse non si dimostra una consegna esterna.
8. Progetto Bilancio Acero, una fonte di testo privata, squadra Conti Acero con Cedro coordinatore e Olmo nel ruolo Controllo. Il codice è sul server da `c9426cd5f1`; il collaudo completo del passo è stato fatto sul Mac, con Chromium e lo stack isolato.
9. Pratica Chiusura Acero. La fonte privata entra. La fonte riservata no. Elena accetta l'invito e vede solo quella pratica. Ivo, non invitato, vede «Invito non disponibile.» Il codice è sul server da `c9426cd5f1`; il collaudo completo del passo è stato fatto sul Mac, con Chromium e lo stack isolato.
10. Un foglio di memoria in Interno Acero si ritrova con la ricerca. Dallo spazio ospiti Ivo vede che la memoria è riservata allo spazio. Vale per `480d5139cb`. Da `83c2e1970c`, senza Arkbrain, la pagina Memoria è nascosta: si controlla invece che il bot non legga né cambi gli appunti dello spazio quando scrive Ivo, che Ivo non cambi le istruzioni dei bot dello spazio ma possa modificare un bot creato da lui, e che chi lascia lo Studio riceva la ricevuta con il nome dello spazio.
11. Il tema scuro resta dopo il ricaricamento. Naso, orecchie o pelo dell'agente restano. La Guida cerca un capitolo. Novità può essere vuota.
12. Officina, se Johnny è acceso: un tavolo e un messaggio. Il modello finto da solo arriva al messaggio. Per la risposta di Johnny servono prima l'account del revisore e il ponte; lo scenario separato usa anche un revisore finto. Oggi sul server Johnny è spento, quindi questo passo non si chiude.
13. Lingua, fuso e utilizzo. La Cassaforte resta vuota. I modelli esterni, la voce dei fornitori e i computer risultano spenti.
14. Strada A: Labs, bacheca e messaggi brevi si aprono. Non si aggiungono credenziali vere. Se l'operatore ha acceso una connessione personale di prova, spegnere «Abbonamenti e chiavi personali» ferma quel modello. Un allegato Riservato non arriva al modello né a uno strumento.
15. Voce, con dati inventati. Il compositore vuoto mostra il microfono; su web e app per computer la cornetta apre **Voce**. Senza fornitore, «Leggi ad alta voce» usa la voce del browser. In una chat Riservata, o non ancora classificata, dettatura e chiamata al bot usano solo il riconoscimento del dispositivo: se non c'è, il microfono resta spento con un avviso, e al servizio vocale non arriva audio. Se la chat diventa Riservata con il microfono aperto, la frase in corso può ancora uscire: si chiude e si riapre il microfono. Fuori dalle chat Riservate, su iPhone il riconoscimento può passare da Apple: non è una prova offline. La voce con audio vero non è ancora provata.

Una prova già fatta con Chromium, quattro sessioni e il modello finto, è arrivata dall'accesso fino al tavolo di Officina. Restano la consegna verso un servizio vero, le azioni di un modello vero, il ripristino delle revisioni e i telefoni fisici.

## Sui telefoni

I pacchetti sono stati rifatti l'8/12 dal commit `d5c12daf2a`, con la voce nuova (`telefoni.md`, commit locale `c54b305e7f`). Non risultano provati su un iPhone o un Android fisico. Non contengono le correzioni del 10/12 sulle chat Riservate (chiamate solo sul dispositivo, avviso Android per la lingua da scaricare): per provarle vanno rifatti da `83c2e1970c` o da un commit successivo. La firma iOS e l'installazione restano da fare. L'account Apple è quello gratuito: il profilo personale dura 7 giorni e si rinnova collegando di nuovo il telefono.

L'app punta a https://test.koalamanager.com e si costruisce con `EXPO_PUBLIC_KOALA_PILOT=1`. Sul Mac servono Node `^24.15.0` oppure `>=26.0.0`, e pnpm `12.18.0`. Scrivere solo «Node 24» ammette versioni troppo vecchie.

iPhone. Nella copia preparata negli artefatti, `koala-team-xcode`, si apre `apps/mobile/ios/KoalaTeam.xcworkspace`. La copia contiene anche la patch di `expo-speech-recognition` per la dettatura solo sul dispositivo; lo workspace non è tracciato da Git. Da una copia pulita si rigenera come descritto in `telefoni.md`. In Xcode si entra con l'Apple ID, si firma in automatico con il Personal Team e si lancia in Release sull'iPhone collegato col cavo. Il bundle della copia preparata è `com.koalamanager.team.pilot`. Se si rigenera il progetto, si sceglie un identificatore proprio e si tolgono le capacità che il profilo gratuito non copre: notifiche push, gruppi di app, domini associati e Sign in with Apple. I passi sono in `telefoni.md`.

Android. Il pacchetto da provare è `koala-team-arm64.apk` negli artefatti della separazione, cartella `telefoni`, costruito da `d5c12daf2a`, pacchetto `com.koalamanager.team`, firma di debug. Accanto resta quello precedente, con `-c9426cd5f1` nel nome. Un altro file con lo stesso nome sta nella cartella artefatti `strada-a` ed è più vecchio: non va scambiato. Si controlla il riassunto SHA-256, si copia sul telefono e si installa. Un'app vecchia con lo stesso nome e un'altra firma va tolta prima.

Prima di consegnare un pacchetto si lancia `python3 apps/koala-pilot/check-mobile-package.py` sul file APK o sulla cartella `KoalaTeam.app`.

Sui due telefoni l'owner controlla accesso, cambio di spazio, ruoli, pratica condivisa con una risposta, Memoria, Aspetto, dettatura, lettura e chiamata al bot, anche in una chat Riservata (solo riconoscimento del dispositivo). Fuori dalle chat Riservate, su iPhone il riconoscimento può passare da Apple: non è una prova offline. La voce dei fornitori resta spenta. Annota modello del telefono, versione del sistema, commit e esito di ogni passo.

## Che cosa non chiude il passaggio

Fornitori veri e Koala Gateway. Telefoni fisici. Johnny acceso. App desktop firmata. Un trasferimento dei dati del Koala di oggi chiede una decisione a parte e una prova su dati inventati.
