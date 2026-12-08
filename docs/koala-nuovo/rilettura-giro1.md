# Rilettura dell’originale · Giro 1

La rilettura copre i 27 commit tra `0781f049b` e `325c723efb`. Il [registro degli agganci](./agganci.md) descrive i punti in cui interviene Koala.

## Permessi

- La ripresa durante il controllo umano del computer richiede un risveglio esplicito o una risposta nella stessa conversazione e dello stesso utente. Il nuovo percorso per i canali esterni resta inattivo nel pilota. Il passaggio di controllo segue ancora le verifiche di stanza e le transazioni dell’originale.
- L’originale riconosce le operazioni di ricerca degli strumenti e instrada le azioni Gmail verso l’account selezionato. L’esecuzione di questi strumenti resta dietro il rifiuto Koala in `run-tools.ts`. Anche il nuovo invito del prompt a creare più agenti passa da quel rifiuto.
- Le revoche del collegamento a un computer usano l’identità del proprietario, controllano la scadenza del collegamento e segnalano eventuali rifiuti. `USER_DEVICE_FORWARD_ORIGIN` resta una configurazione dell’operatore. La prova mirata di revoca verifica l’identità e il collegamento. Manca una prova con il pacchetto desktop Koala.
- La decisione del giro riapre il riconoscimento e la sintesi in locale. Il catalogo dei fornitori vocali è vuoto nel pilota. L’API rifiuta l’uso e la configurazione delle credenziali vocali prima di contattare un fornitore. Restano sospese le chiamate sul server e la telefonia.

## Database

- L’originale aggiunge cinque colonne facoltative per le ricevute, una tabella con policy riservata al contesto di sistema e un indice concorrente. Le prime 399 migrazioni si sono applicate a PostgreSQL vuoto. Il pilota mantiene la propria regola per il contesto RLS dei tentativi, anche con la nuova misura dei tempi di connessione.
- La migrazione Koala aggiunge `koala_appearance` con chiave per persona. PostgreSQL applica le policy anche al proprietario della tabella. Il ruolo applicativo può leggere, inserire e aggiornare la sola riga dell’utente autenticato. La prova esegue un aggiornamento concorrente di tema e avatar e verifica che un’altra persona non possa leggere, aggiornare o inserire una riga altrui.
- Lo schema è additivo. Il codice della release precedente può continuare a operare sui propri dati durante il passaggio. Per tornare al codice precedente si conserva la tabella, così le preferenze restano disponibili a un aggiornamento successivo.

## Uscite dei dati

- Linq per WhatsApp, iMessage, RCS e SMS, impostazioni dinamiche, callback di consegna e invii dei nuovi canali entrano spenti. L’avvio dell’API Koala salta la configurazione di messaggistica e il comando amministrativo rifiuta la configurazione nel pilota. Il controllo di salute verifica `messaging=false`. Per riaprire questi canali occorre verificare destinatari, livelli, identità e permessi di spazio su invio, risposta e ricevuta.
- L’attribuzione del visitatore alla registrazione resta inattiva con `ANALYTICS_PROVIDER=none` nel preset Koala. La pagina marketing dell’originale ha il proprio codice e resta fuori dall’installazione del pilota.
- L’originale fa leggere al modello un estratto di testo dopo `attach_file`. Il percorso è ancora dietro il blocco degli strumenti Koala. I file allegati dalle persone seguono l’ammissione e i livelli già provati. La scelta dei modelli e le richieste a Cedro sono state riprovate contro il fornitore simulato.
- I nuovi tentativi Boat riguardano operazioni già autorizzate verso un trasporto configurato. La prova del giro usa il sandbox finto. La revoca desktop usa l’origine di inoltro della propria installazione e conserva la verifica del proprietario.
