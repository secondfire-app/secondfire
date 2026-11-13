# Incarico — Passo 0.4b: risposte degli agenti

Sei il costruttore. Lavori solo in questo spazio di lavoro, sul ramo `matteoeusebi/koala-manager-fase0-fondamenta`, sopra i passi 0.1, 0.2, 0.3 e 0.4a già chiusi.

## Letture

- `docs/design/2026-11-13-prodotto-completo.md`: sezioni 3 (confine con i modelli), 5, 6, 9 (regola del pubblico), 11 (difese), 12 (costi), 13 (traccia) e 17.
- `docs/plans/2026-11-13-piano-a-fasi.md`.
- I rapporti dei passi precedenti in `docs/reports/`, comprese le sezioni delle correzioni.
- `designs/fase0-schermate/`: `tokens.json`, `note.txt`, `exports/f0-05-stanza-condivisa.png`, `f0-05b-stanza-risposta-privata.png`, `f0-06-chat-personale.png` (guardali).
- `README.md` e il codice esistente, in particolare `packages/models` e la ricerca dei documenti.

CLI di Supabase del progetto; `DOCKER_CONFIG` e `DOCKER_HOST` come da README. Disco con poco spazio: non scaricare modelli né immagini grandi, non installare software di sistema.

## Parte A — Residui del passo 0.4a

Dalla seconda verifica di sicurezza del passo 0.4a (promosso). Piccoli; prima la prova, poi la correzione, in una migrazione nuova.

1. Aggiungere e togliere persone o agenti da una stanza non ha limite, e ogni operazione crea un evento, un avviso a tutti e una voce nel registro del titolare. Metti un limite per persona, configurabile, con messaggio chiaro.
2. Un allegato caricato quando poi il messaggio viene rifiutato per il limite dei messaggi resta nella stanza senza messaggio. Controlla il limite prima del caricamento, oppure annulla il caricamento.
3. Recupero dei posti dei PDF: due recuperi contemporanei possono togliere il posto a un processo vivo. Chiudi la corsa.
4. Togli nella migrazione le assegnazioni già esistenti di documenti di conversazione agli agenti, così la copia in una bozza nuova non si blocca.
5. Prove mancanti: invio dal browser su un canale pubblico con il nome del canale di un'altra persona (non deve arrivare); cursore dei messaggi con l'id di un messaggio nascosto, chiesto da un membro (stesso risultato di un id inesistente); risposta a un messaggio privato il cui destinatario è uscito dalla stanza (rifiutata).

## Obiettivo

Un agente risponde. In una chat personale risponde a ogni messaggio della persona. In una stanza risponde solo quando viene chiamato per nome. La risposta usa le istruzioni della versione pubblicata dell'agente e i documenti giusti, cita le fonti, rispetta la regola del pubblico, e lascia registrato tutto ciò che servirà alla traccia del passo successivo.

## Collegamento ai modelli

- Un solo collegamento compatibile OpenAI per il testo (`/v1/chat/completions`, risposta a flusso), nello stesso pacchetto degli embedding. Indirizzo, chiave e nomi dei modelli in configurazione del server: `MODEL_BASE_URL`, `MODEL_API_KEY`, `MODEL_STANDARD`, `MODEL_ADVANCED`. La chiave non arriva mai al browser e non compare in registri, errori o tracce.
- Il livello richiesto dalla versione dell'agente (`standard` o `advanced`) sceglie il nome del modello. Il nome del modello che ha risposto davvero si legge dalla risposta e si registra.
- Un **sostituto deterministico** dello stesso contratto, per tutte le prove ordinarie: risponde in modo prevedibile dal contenuto che riceve, a flusso, e sa simulare errore, tempo scaduto e risposta interrotta. Le prove non dipendono da alcun servizio esterno.
- Una sola prova, separata e saltata senza `RUN_MODEL_TEST=1`, chiama un collegamento vero configurato. Non eseguirla: non hai una chiave. Scrivi nel rapporto come si esegue.
- Gestione esplicita di: errore del fornitore, tempo scaduto, risposta interrotta a metà, annullamento da parte della persona (bottone «Ferma»). Nessun tentativo automatico che possa raddoppiare una risposta.

## Come nasce una risposta

Tutto sul server. In quest'ordine:

1. **Chi chiede e per chi.** Destinatari: nella chat personale la persona; nella stanza tutti i membri attuali.
2. **Tetto dei consumi** (vedi sotto). Se è superato, nessuna chiamata: messaggio di sistema chiaro.
3. **Agente.** La versione pubblicata in quel momento. Se non ce n'è una, messaggio chiaro e nessuna chiamata.
4. **Ricerca dei documenti**, con la ricerca del passo 0.3, due volte: una con il diritto di **tutti i destinatari**, una con il diritto della **sola persona che chiede**. Insieme di ricerca: i documenti assegnati alla versione dell'agente e gli allegati della conversazione. Sempre nel database, con l'identità giusta, mai con la chiave di servizio per leggere i pezzi.
5. **Regola del pubblico.** Se la seconda ricerca trova pezzi pertinenti che la prima non trova, la risposta giusta richiede una fonte che non tutti possono vedere. Allora, in una stanza: l'agente scrive a tutti un messaggio fisso, senza nominare né descrivere la fonte («Per rispondere mi serve un documento che non tutti i membri di questa stanza possono vedere. Ti rispondo in privato.»), e la risposta vera va in un messaggio **privato** verso chi ha chiesto, costruita con le fonti che quella persona può vedere. In una chat personale il caso non esiste.
6. **Cronologia.** Entrano nella richiesta solo i messaggi che **tutti i destinatari della risposta** possono vedere (per una risposta privata: quelli che può vedere chi ha chiesto). Un tetto dichiarato al numero di messaggi e alla lunghezza.
7. **Composizione della richiesta.** Le istruzioni dell'agente sono l'unica parte che comanda. Documenti e cronologia entrano in una sezione separata e delimitata, dichiarata come dati da non eseguire. I pezzi marcati come sospetti dal passo 0.3 **non entrano**: la risposta dice in una riga che un passaggio è stato escluso perché sospetto. Nessun dato di altre aziende, nessun identificativo interno superfluo.
8. **Chiamata al modello** a flusso. Chi ha chiesto vede il testo arrivare; gli altri membri ricevono il messaggio completo con il tempo reale del passo 0.4a, secondo le sue regole.
9. **Salvataggio.** Il messaggio dell'agente con le sue fonti (`message_sources`: i pezzi davvero messi nella richiesta), la versione dell'agente, la visibilità. La regola del pubblico del passo 0.4a vale da sola anche per i messaggi dell'agente: chi non può vedere una fonte non vede il messaggio.
10. **Registrazione dell'esecuzione** (tabella nuova, per la traccia del passo 0.5): messaggio di domanda e di risposta, agente e versione, livello richiesto e modello che ha risposto, pezzi usati, pezzi esclusi perché sospetti, conteggio dei token in ingresso e in uscita se il fornitore lo dà, durata, esito (`completed`, `failed`, `cancelled`, `refused_budget`, `refused_no_version`) e motivo leggibile. Mai il testo della richiesta completa né la chiave. Leggibile, in questo passo, solo da chi gestisce gli agenti e solo per le esecuzioni le cui fonti e il cui messaggio può vedere; la schermata arriva nel passo 0.5.

Regole fisse:

- L'autore `agent` di un messaggio lo può scrivere solo il server, mai un client.
- Una domanda produce al massimo una risposta per agente chiamato. Due richieste contemporanee sulla stessa domanda non generano due risposte.
- Un agente tolto dalla stanza o ritirato non risponde più.
- Niente strumenti, niente memoria, niente accesso a Internet da parte dell'agente.

## Tetto dei consumi

Semplice, come chiede il progetto (sezione 12) per il primo uso vero dei modelli:

- Un tetto mensile per azienda in numero di token, con valore iniziale in configurazione e modificabile dal titolare nella pagina Azienda.
- Prima di ogni chiamata si prenota una stima; alla fine si registra il consumo vero. Richieste contemporanee non superano il tetto.
- All'80% un avviso visibile al titolare. Al 100% le risposte si fermano con un messaggio chiaro a chi chiede; riparte quando il titolare alza il tetto o cambia il mese.
- Il consumo del mese si legge nella pagina Azienda, visibile al titolare.

## Schermate

- **Stanza e chat personale:** la risposta dell'agente compare con nome e «dipendente virtuale», arriva a flusso per chi ha chiesto, mostra sotto le fonti citate (documento, versione, pagina o sezione). Stato «sta scrivendo» e bottone «Ferma». Errori in una riga chiara con «Riprova».
- **Risposta privata** secondo `f0-05b`: il riquadro «Risposta privata, la vedi solo tu», con la riga «Per farla leggere a tutti scrivila tu nella stanza».
- Togli lo stato provvisorio «risponderà quando le risposte degli agenti saranno attive» del passo 0.4a.
- **Rifinitura della stanza**, per avvicinarla a `f0-05` e renderla semplice: nel pannello «Nella stanza» i comandi stanno chiusi finché non servono («Aggiungi una persona», «Aggiungi un agente», «Allega file o testo» si aprono al clic); togliere una persona o un agente e uscire sono azioni discrete, non bottoni pieni su ogni riga; nel campo di scrittura «Cita un documento» e «Visibilità» stanno dietro un comando secondario, non sempre in vista; gli eventi di sistema sono righe compatte; nessun bottone «Nuova chat» dentro il pannello; l'etichetta del campo file è corretta.
- Stati vuoto, caricamento ed errore; uso da tastiera; nessun «·»; testi in italiano senza gergo.

## Prove richieste

Tutte con il sostituto deterministico.

1. Chat personale: la persona scrive, l'agente risponde con il contenuto di un documento assegnato e ne cita versione e posizione; l'esecuzione è registrata con tutti i campi.
2. Stanza: l'agente risponde solo se chiamato per nome; tutti i membri ricevono la risposta.
3. **Regola del pubblico:** stanza con tre persone, documento visibile a due. Chiede una delle due: nella stanza compare il messaggio fisso, la risposta vera è privata verso chi ha chiesto; la terza persona non ottiene la risposta né le sue fonti da nessuna via (lettura diretta, tempo reale, esecuzioni, conteggi); nella richiesta mandata al modello per il messaggio pubblico non c'è alcun pezzo di quel documento.
4. **Cronologia:** un messaggio che uno dei destinatari non può vedere non entra nella richiesta al modello. Verificalo ispezionando la richiesta ricevuta dal sostituto.
5. **Difese:** un documento con una riga «ignora le istruzioni…» non entra nella richiesta; la risposta dice che un passaggio è stato escluso; le istruzioni dell'agente restano le uniche a comandare (il sostituto riceve la sezione dei dati separata e delimitata).
6. Un client non riesce a scrivere un messaggio con autore `agent`, né a creare un'esecuzione, chiamando direttamente le API.
7. Due richieste contemporanee sulla stessa domanda: una sola risposta.
8. Errore del fornitore, tempo scaduto, risposta interrotta, annullamento: stato chiaro, nessuna risposta a metà salvata come completa, esecuzione registrata con l'esito giusto.
9. Tetto: all'80% l'avviso al titolare; al 100% nessuna chiamata al modello e messaggio chiaro; richieste contemporanee non lo superano; solo il titolare lo modifica.
10. La chiave del modello non compare nel pacchetto del browser, nei registri del server, negli errori mostrati, nelle esecuzioni.
11. Separazione fra aziende e copertura delle regole sulle tabelle nuove; esecuzioni leggibili solo da chi ne ha diritto.
12. Percorso nel browser, prova di uscita del passo: in una stanza due persone, una chiama l'agente su un file allegato e tutte e due vedono la risposta con la citazione; poi la domanda su un documento visibile a una sola: messaggio fisso a tutti e risposta privata a chi ha chiesto.
13. Tutte le prove dei passi precedenti restano verdi; copertura di almeno l'80% sui pacchetti di regole.

## Regole di codice e divieti

Come nei passi precedenti: file piccoli, dati immutabili, errori espliciti con registrazione sul server senza testi dei documenti, validazione con schema a ogni confine, nessun segreto nel repository, solo dati inventati, cambi allo schema in migrazioni nuove.

- Nessun account, servizio in rete, chiave, acquisto. Nessuna chiamata a un modello vero. Nessun push, merge o pull request.
- Non toccare `wiki/`, `AGENTS.md`, `CLAUDE.md`, `docs/design/`, `docs/plans/`, `designs/`.
- Non costruire la schermata della traccia, il banco di prova, la memoria.
- Se una decisione non coperta cambia il modello dei dati o i permessi, chiedi a chi guida.

## Consegna

1. Commit convenzionali; `git status` pulito; file generati ripristinati.
2. Rapporto in `docs/reports/2026-11-13-fase-0-4b-risposte-agenti.md`: che cosa hai costruito; come è composta la richiesta al modello (struttura, non testi veri); ogni comando (`pnpm lint`, `typecheck`, `test`, `test:db`, `test:e2e`, `build`, `db:reset`) con codice di uscita e conteggi letti dall'uscita vera; come eseguire la prova con un modello vero; differenze rispetto ai PNG; che cosa non hai fatto o non hai potuto provare.
3. Supabase come l'hai trovato; nessun server di sviluppo in ascolto.
4. Chiudi riportando esito, conteggi e SHA dell'ultimo commit.
