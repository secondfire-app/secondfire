# Freefall in Secondfire

## Ambiente di prova

Il motore ufficiale [Freefall 0.3.0](https://github.com/walidboulanouar/freefall/releases/tag/v0.3.0) lavora sul computer che esegue il gesto. La prova copre l'apertura reversibile della scheda di un documento inventato. Usare soltanto l'applicazione di prova e computer dedicati. Non usare dati, siti o credenziali aziendali. Un'applicazione che dichiara di aprire una scheda potrebbe eseguire altro codice. La verifica del risultato non annulla un'azione.

La build scarica il sorgente alla revisione fissata, controlla SHA-256 e installa solo pacchetti binari con le impronte del progetto. Ogni sessione avvia il gestore WebSocket di `freefall serve` su una coppia di socket già collegati. Non ci sono porta di servizio, MCP, accesso dal telefono o modello remoto. Il programma usa Demo, regole locali e una routine ufficiale di un passo. Voce, note e registrazione della sessione sono spente. La prova verifica il protocollo e il risultato visibile, senza misurare la capacità di un modello di interpretare richieste libere.

## Computer del bot

Abilitare `SECONDFIRE_PILOT=1` e `SECONDFIRE_COMPUTER_LAB=1` in un ambiente isolato. Impostare anche `SECONDFIRE_FREEFALL_TARGETS` su API e worker con lo stesso elenco JSON. Esempio con valori inventati

```json
[{"spaceId":"space-1","userId":"user-1","botId":"bot-1","company":"Officina Luna","site":"https://records.example.test"}]
```

Per ogni bot dedicato indicare una persona, una ditta e un'origine esatta. HTTPS è obbligatorio salvo per `localhost` nella prova isolata. La configurazione vuota lascia disponibili le regole Secondfire esistenti. Una configurazione malformata blocca le azioni. Aggiornare insieme immagine, supervisore, API e worker prima di assegnare bot. Una vecchia immagine non può eseguire il comando.

1. Dalla chat privata della persona abilitata, aprire la pagina di prova nel browser del bot e leggere la pagina. La navigazione resta soggetta alle regole del browser.
2. Chiedere di aprire la scheda D14. Il bot indica un solo pulsante nella pagina principale. Il modello non fornisce codice, selettori, coordinate o autorizzazioni al motore.
3. Secondfire ricontrolla identità, lavoro, controllo dello schermo, origine, ditta, documento e pulsante. Il motore riceve solo il ritaglio del pulsante e il suo nome accessibile. La routine risolve il pulsante sulla nuova immagine e applica le regole di sicurezza. La sessione di anteprima termina senza clic.
4. La scheda mostra ditta, documento, sito e pulsante. La conferma obbligatoria di Freefall vale una volta e scade entro un minuto. Negli altri casi si applicano le regole Secondfire, comprese le autorizzazioni temporanee sullo stesso lavoro per dieci minuti al massimo. Le autorizzazioni per ditta restano separate sullo stesso sito. Revocare il sito rimuove anche quelle per ditta.
5. Con autorizzazione valida, Secondfire ripete i controlli in una nuova sessione privata e confronta proposta, immagine e bersaglio. Un solo esecutore consuma il bersaglio prima del clic. La scheda deve aprirsi nella stessa pagina e mostrare il documento richiesto. Stop, scadenza, perdita della finestra o esito incerto impediscono la ripresa automatica. Se manca un riscontro, controllare il documento a mano prima di iniziare un nuovo lavoro.

La pagina di riferimento è [record.html](../infra/sandboxes/computer/secondfire-freefall/tests/record.html). La ditta è sia nel titolo sia in `data-secondfire-company`. Il pulsante indica il documento e controlla la sezione nascosta con `aria-controls`. La sezione ripete il documento in `data-secondfire-record` e nel titolo. Il computer rifiuta i campi di inserimento, le cornici, le finestre modali e i pulsanti fuori vista. Un cambio di scheda o una modifica durante l'attesa invalidano il bersaglio anche tornando alla situazione iniziale.

## Prove ripetibili

Dalla radice del progetto, su una macchina di prova con Docker e supporto Linux x86-64, costruire l'immagine e avviarla senza rete. Attendere l'avvio di Xvfb e del bus di sessione. Questi comandi creano e poi eliminano soltanto il contenitore di prova.

```sh
docker build --platform linux/amd64 --build-arg BROWSER=chromium -t secondfire-freefall:test infra/sandboxes/computer
test_id=$(docker run --network none --platform linux/amd64 --shm-size=256m -d secondfire-freefall:test)
docker cp infra/sandboxes/computer/secondfire-freefall/tests "$test_id:/tmp/test"
docker exec "$test_id" python3 -I -B -S -c 'import sys, runpy; sys.path.insert(0,"/opt/secondfire-freefall"); runpy.run_path("/tmp/test/test_bridge.py",run_name="__main__")'
docker exec "$test_id" timeout 200 python3 -I -B /tmp/test/image.py
docker rm -f "$test_id"
```

La prova usa Chromium, X11, XInput2 e AT-SPI. Il server locale mostra un documento inventato. I messaggi alterati, le conferme incomplete e le risposte doppie devono fermare il motore. I test delle autorizzazioni PostgreSQL richiedono un database migrato e usa e getta.

```sh
pnpm exec vitest run packages/adapters/src/runs/tools/secondfire-freefall-gate.test.ts infra/sandboxes/supervisor/src/page-browser-route.test.ts packages/db/src/computers/secondfire-freefall-rules.test.ts
VERIFY_DATABASE=1 pnpm exec vitest run packages/db/src/computers/secondfire-freefall-rules.postgres.test.ts
```
