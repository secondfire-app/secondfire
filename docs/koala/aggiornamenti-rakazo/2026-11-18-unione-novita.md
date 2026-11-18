# Aggiornamento del 18 novembre

La copia in uso è ferma alla versione precedente. La tabella riporta le scelte per la prossima versione. Il codice compila in tutti i pacchetti. Le prove mirate su gestione degli accessi, memoria locale e conferma delle routine da evento sono riuscite. La verifica dell’intero aggiornamento resta aperta.

## Chat, telefono e Mac

| Funzione                                                                                | Scelta                                                 |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Aprire la chat e cambiare spazio più rapidamente, mostrando subito gli ultimi messaggi  | Accesa                                                 |
| Allegare video QuickTime e 3GP, foto HEIC e HEIF e archivi RAR e 7z, anche dal telefono | Accesa                                                 |
| Citare il testo selezionato con Cmd+L sul Mac o Ctrl+L sugli altri computer             | Accesa                                                 |
| Lasciare aperta la domanda dell’agente finché qualcuno risponde                         | Accesa                                                 |
| Mostrare che l’agente aspetta una risposta anche dopo aver riaperto la chat             | Accesa                                                 |
| Togliere il pallino della chat dopo la lettura                                          | Accesa                                                 |
| Ricevere le notifiche su tutti i propri dispositivi                                     | Accesa                                                 |
| Inviare file e immagini nelle risposte WhatsApp                                         | Adattata. Richiede un collegamento WhatsApp già attivo |
| Uscire dall’app Mac fermando anche gli agenti                                           | Accesa                                                 |
| Ripristinare la finestra del Mac e consultare la guida ai permessi                      | Accesa                                                 |

## Agenti, aspetto e memoria

| Funzione                                                                                     | Scelta                                                                                           |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Spiegare agli agenti che cos’è Koala                                                         | Adattata. Il testo evita nomi di modelli e fornitori                                             |
| Cambiare modello e impegno direttamente nella chat                                           | Adattata. Un solo pulsante mostra il catalogo Koala                                              |
| Avviare una routine da un evento Git, da un servizio esterno, da un messaggio o da una email | Adattata. Prima di agire serve il permesso della persona. La prova di questa regola resta aperta |
| Usare la routine dentro o accanto alla chat                                                  | Accesa                                                                                           |
| Importare da Grok le routine e le memorie, separate per documento                            | Accesa                                                                                           |
| Usare il menu dell’app e la scheda di anteprima dell’agente nella barra chiusa               | Adattata. Restano l’aspetto e il koala di Koala                                                  |
| Aggiornare le icone laterali e il campo delle istruzioni                                     | Adattata all’aspetto Koala                                                                       |
| Usare la memoria condivisa, i fogli, la mappa e le ricevute                                  | Resta la memoria Koala. Il collegamento locale è stato provato senza chiedere un nuovo consenso  |
| Dettare un messaggio                                                                         | Resta il servizio di dettatura configurato nell’installazione                                    |

## Persone, consumi e sicurezza

| Funzione                                                                                                            | Scelta                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invitare una persona esterna in un solo spazio                                                                      | Adattata. La prova ha confermato gli stessi limiti sugli agenti e sulle chat personali a parità di permessi                                                                                         |
| Invitare una persona nell’organizzazione                                                                            | Adattata. Se l’invio email è già configurato si può spedire l’invito. Altrimenti si copia il link                                                                                                   |
| Gestire i membri e cambiare organizzazione dallo stesso menu                                                        | Accesa                                                                                                                                                                                              |
| Rimuovere chi possiede uno spazio                                                                                   | Adattata e provata. Se manca un successore idoneo già nello spazio, Koala chiede di nominare un altro proprietario e conserva gli inviti. Chi effettua la rimozione non guadagna accessi automatici |
| Consultare i consumi per agente, modello e giorno del calendario locale                                             | Accesa                                                                                                                                                                                              |
| Cancellare i messaggi dopo un numero di giorni scelto dal gestore                                                   | Spenta in partenza. La copia in uso conserva le sue impostazioni                                                                                                                                    |
| Rinnovare correttamente la sessione di accesso                                                                      | Accesa                                                                                                                                                                                              |
| Gestire testi molto lunghi senza rallentamenti sproporzionati e aggiornare i componenti con correzioni di sicurezza | Accesa                                                                                                                                                                                              |
| Usare orari coerenti nella banca dati e rifiutare indirizzi di accesso alle app non validi                          | Accesa                                                                                                                                                                                              |
| Chiedere il permesso prima di salvare una competenza dopo aver letto materiale esterno                              | Accesa                                                                                                                                                                                              |

## Funzioni che restano spente

| Funzione                                                   | Scelta |
| ---------------------------------------------------------- | ------ |
| Pagamenti, prove commerciali, crediti e offerte di modelli | Spenta |
| Affiliazioni e sito commerciale                            | Spenta |
| Promemoria per collegare un modello                        | Spenta |
| Voce o azioni a pagamento fornite dal gestore              | Spenta |
| Configurazione della messaggistica ospitata                | Spenta |
| Controlli esplorativi settimanali automatici               | Spenta |
| Configurazione automatica del proxy del browser            | Spenta |
| Aggiornamenti programmati dell’installazione               | Spenta |
| Misurazione degli accessi agli abbonamenti                 | Spenta |
| Automazioni esterne di compilazione e pubblicazione        | Spenta |

Quando una routine avviata da un evento vuole leggere una pagina web, chi possiede la routine o ha accesso pieno all’agente vede l’azione e l’indirizzo. Il sì permette quella sola lettura. Un secondo indirizzo o un reindirizzamento richiede una nuova decisione. In attesa, nessuna richiesta parte.

**Modelli personali — adattata.** Se hai più collegamenti allo stesso servizio, il modello di riserva conserva quello che hai scelto. Una vecchia offerta a credito resta spenta e non viene addebitata. Per gli abbonamenti supportati puoi controllare se Koala ha ancora un accesso salvato oppure accedere di nuovo.

**Pannello dell’agente — adattata.** Da Computer e Controlli puoi chiudere subito il pannello e tornare alla chat, anche sul telefono. La freccia ti riporta alla scheda dell’agente.
