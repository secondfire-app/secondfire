# Koala Team nuovo · Giro 3

## Per chi decide

Sul Mac abbiamo installato Koala Team in contenitori locali, con un database vuoto e Studio Acero, un’azienda inventata. La titolare ha concesso Cedro a una persona e al suo agente. La commercialista ha risposto nella sola pratica condivisa. La memoria ha ritrovato il foglio in Ufficio. Il documento Riservato è rimasto fuori dal modello.

Abbiamo copiato e ripristinato il database, poi installato l’aggiornamento sulla copia. L’azienda, i suoi permessi e la pratica sono rimasti disponibili. La nuova regola di spazio ha impedito a un membro di creare un agente dopo che la titolare ha chiuso quella possibilità. Il ritorno alla prima versione ha riaperto lo stesso Studio Acero.

Il desktop ha sei file Rakazo in meno da ritoccare quando arriva un aggiornamento. Il nuovo giro porta un aggiornamento di Rakazo con tre conflitti risolti. La [procedura di passaggio](./passaggio.md) indica come installare, verificare e tornare indietro.

L’owner deve scegliere dominio e DNS, firma Apple, fornitori veri e dati che potranno ricevere, prova sui suoi iPhone e Android e giorno del passaggio. Deve anche decidere quali dati del Koala di oggi conservare o trasferire.

## Unione e desktop

Il merge locale `d444d57fcb` incorpora `04f35e7ed1`, un aggiornamento dopo `2c7c7d4628`. Git ha segnalato tre percorsi, tutti nel percorso di scelta del modello. Il conteggio finale è **72 file originali**, con **64 agganci al comportamento** e **8 file di supporto**. Le sostituzioni desktop sono limitate ai letterali dei file interessati. La build genera la variante della finestra di configurazione e aggiunge il messaggio al catalogo italiano. [Misura](./misura.md#quarta-unione-reale) · [Agganci](./agganci.md)

Lo scanner ha trovato **zero occorrenze** di `rakazo.com`, `elie222` e `ghcr.io/elie222` in tutta la cartella desktop compilata. Il bundle Koala contiene `https://app.koalamanager.com` e lo schema `koala-team`. La compilazione senza preset conserva dominio e schema Rakazo. Chromium ha mostrato «Benvenuto in Koala Team» con entrambe le preferenze di aspetto usando la pagina compilata e un ponte di prova. Il DMG del giro precedente resta l’ultima prova di confezionamento. Passano **131 prove mirate** su 6 file con un solo worker, i controlli tipi di desktop, API, adattatori e worker e il lint dei file di codice modificati.

## Prova generale sul Mac

| Fase | Esito | Tempo |
| --- | --- | ---: |
| Immagine iniziale `a031bfd273` | Dockerfile di produzione Rakazo con preset e migrazioni Koala, Linux arm64 nella VM Colima | 3 min 26 s |
| Installazione iniziale | 400 migrazioni, PostgreSQL 18, API, worker, web e Caddy avviati e pronti | 14,1 s |
| Primo titolare e altri cinque account di prova | Sei login verificati dal comando di bootstrap dell’immagine | 6,9 s |
| Scenario ridotto prima dell’aggiornamento | Verifica di ruoli, pratica, memoria, chiamata locale ammessa e turno con Riservato respinto | 1,9 s |
| Copia e ripristino PostgreSQL | Dump di 971.895 byte, ripristino in database separato. Stessi conteggi per migrazioni, utenti, turni e allegati | 0,42 s + 0,71 s |
| Immagine successiva `d444d57fcb` | Stesso confezionamento. Due tentativi hanno esaurito la memoria della VM durante il web. La build è passata con PostgreSQL fermo e 2 GiB di swap temporaneo nella VM. | 1 min 18 s, cache calda |
| Migrazione della copia | Applicata `20270116120000_space_policies`, per un totale di 401 migrazioni | 2,19 s |
| Avvio del candidato e controllo | Stesso titolare, pratica, memoria e protezioni. Solo la titolare può cambiare la politica dello spazio. | 5,78 s + 2,25 s |
| Ritorno | Immagine precedente su database originale a 400 migrazioni. Riletti concessione, pratica e memoria. | 5,80 s per l’avvio |

Il login `rakazo_app` operava senza privilegi amministrativi né bypass delle regole di riga. L’API ha riportato analitica, affiliazione e messaggistica spente, nessuna integrazione, nessun fornitore di posta, pagamenti o agenti ospitati. API, worker e web erano su reti senza uscita predefinita. Il finto Cedro ascoltava sul loopback dell’API. Il collaudo ha usato il proxy HTTP su loopback e dati inventati. TLS pubblico, DNS, collegamenti reali, Johnny, squadre, app native e trasferimento dal vecchio Koala sono fuori dallo scenario ridotto.

Contenitori, reti, volumi, immagini e swap del collaudo sono stati rimossi. Colima è spento. Configurazione di prova, script, schermate e log sono negli artefatti `separazione-modifiche/2026-12-08-giro3`. I commit restano locali e il server di prova è rimasto fuori dalle operazioni.
