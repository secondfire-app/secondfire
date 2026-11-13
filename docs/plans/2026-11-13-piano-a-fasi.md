# Koala Manager — piano a fasi

Data: 13/11/2026. Stato: **in attesa dell'approvazione dell'owner**; le fondamenta (passo 0.1) sono partite su richiesta esplicita dell'owner del 13/11: «puoi fare un piano a fasi completo e incominciare dalle fondamenta?».

Avanzamento: passo 0.1 chiuso il 13/11 (commit `54d129d`: 35 prove sulle regole, 93 sul database, 7 nel browser; rilettura di sicurezza promossa al secondo giro). Passo 0.2 chiuso il 13/11 (commit `ac22d76`: 49, 128 e 9 prove; rilettura di sicurezza promossa, residui medi e bassi passati al passo 0.3). Passo 0.3 chiuso il 13/11 (commit `8e9449a`: 93, 208 e 13 prove più la prova vera con il modello dell'indice; rilettura di sicurezza bocciata al primo giro per il registro degli accessi, promossa al secondo; residui passati al passo 0.4a). Passo 0.4a chiuso il 13/11 (commit `00def48`: 107, 267 e 15 prove; rilettura di sicurezza bocciata al primo giro per un conteggio che rivelava messaggi nascosti, promossa al secondo). Passo 0.4b chiuso il 13/11 (commit `2b304b4`: 130, 298 e 19 prove; rilettura di sicurezza promossa al primo giro, residui medi sul tetto dei consumi passati al passo 0.4c).

Progetto di riferimento: [prodotto completo](../design/2026-11-13-prodotto-completo.md).
Questo piano dice in che ordine si costruisce, a pezzi piccoli, e con quale prova si chiude ogni pezzo. Non contiene date: l'avanzamento si misura sulle prove superate.

## Come si lavora a ogni passo

1. Un incarico scritto: che cosa costruire, che cosa non toccare, quale prova lo chiude.
2. Un agente costruisce in uno spazio di lavoro separato.
3. Chi guida controlla con una prova vera, eseguita sul computer.
4. I passi che toccano separazione fra aziende, permessi, memoria, difese o soldi hanno anche una rilettura di un'altra azienda.
5. A fase chiusa si chiede all'owner se unire il lavoro nel ramo principale.

La parte grafica è affidata a Leonardo (suite ArtCraft): disegna le schermate, chi costruisce le applica.

## Fermate dell'owner

| Fermata | Dove nel piano |
|---|---|
| Spesa per i modelli | Passo 0.4: senza, gli agenti rispondono solo con un modello di prova |
| Costo del progetto Supabase per Koala e messa in rete | Passo 0.1b |
| Account dedicati a Koala e Render | Quando la prova sull'account di Donald Labs non basta più |
| Documenti veri di Koala o di clienti | Prima di ogni caricamento; con i clienti solo dopo la fase 5 |
| Unire nel ramo principale | A ogni fase chiusa |
| Parere legale, persona per i guasti | Passo 7.6 |

## Fase 0 — Fondamenta e officina

| Passo | Che cosa | Prova che lo chiude |
|---|---|---|
| 0.1 | Scheletro del progetto, accesso, azienda, persone, reparti, ruoli, separazione fra aziende | Una persona entra, crea un reparto, invita un collega; un utente di una seconda azienda non vede né modifica nulla della prima; la prova automatica controlla tutte le tabelle |
| 0.1b | Messa in rete delle fondamenta su Vercel e Supabase, dentro l'account di Donald Labs per la prova (decisione dell'owner del 13/11). Prima di aprire l'indirizzo: conferma dell'email attiva, protezione del collegamento di conferma dell'accesso, nessuna password impostabile senza un invito accettato | Da un altro computer una persona invitata entra dall'indirizzo in rete; le prove di separazione passano anche sul database in rete |
| 0.2 | Officina degli agenti: scheda, istruzioni, versioni, pubblicazione e ritiro | Si crea un agente, se ne salvano due versioni, si torna alla prima |
| 0.3 | Documenti: caricamento, divisione, indice, ricerca filtrata dai permessi, citazione | Una domanda trova il pezzo giusto e cita documento e versione; chi non può vedere il documento non lo riceve |
| 0.4a | Chat personali e stanze condivise con allegati e tempo reale, senza risposte degli agenti | Due persone in due sessioni: messaggi e file compaiono senza ricaricare; chi non è nella stanza non la vede; una chat personale non è visibile a nessun altro |
| 0.4b | Risposta dell'agente attraverso il collegamento ai modelli, con la regola del pubblico, la risposta privata e un tetto semplice dei consumi | In una stanza un agente chiamato per nome risponde citando il file; se una fonte non è visibile a tutti lo dice e risponde in privato a chi ha chiesto |
| 0.4c | Connettore personale: ogni persona usa il proprio abbonamento (Claude, ChatGPT, Grok) attraverso il programma ufficiale del fornitore sul proprio computer, scegliendo modello e sforzo. Decisione dell'owner del 13/11. Gemini escluso dalle condizioni di Google | Una persona collega il computer con un codice, sceglie modello e sforzo, chiama un agente e la risposta arriva dal suo abbonamento; un collega senza connettore riceve un messaggio chiaro; mai l'abbonamento di una persona per la richiesta di un'altra |
| 0.5 | Traccia di ogni risposta | Per una risposta si leggono versione dell'agente, documenti usati, modello, costo e tempo |
| 0.6 | Banco di prova: casi, esecuzione, confronto fra due versioni | Dieci casi girano su un agente; il confronto fra due versioni mostra quali casi cambiano |
| 0.7 | Schermate secondo i disegni di Leonardo | Le schermate della fase 0 corrispondono ai disegni approvati |
| 0.8 | Prova di uscita della fase | La prova scritta nel progetto, sezione 17, riga della fase 0, eseguita per intero |
| 0.9 | Prova a distanza con il team Koala | Un collega a distanza entra e usa una stanza condivisa |

## Fase 1 — Memoria

| Passo | Che cosa | Prova che lo chiude |
|---|---|---|
| 1.0 | Autorità minima: responsabile di un lavoro, delega, limiti, controllo di approvazione | Una proposta di regola di reparto si approva solo da chi ha la delega; sopra il limite viene fermata |
| 1.1 | Archivio dei ricordi: ambiti, stati, fonte, soggetto, regole di accesso | Un ricordo di reparto non è leggibile da un altro reparto; la prova gira su tutti gli ambiti |
| 1.2 | «Ricordati che…» e uso dei ricordi nelle risposte, con filtro e precedenze | Una preferenza detta oggi vale in una chat nuova; la traccia elenca i ricordi usati |
| 1.3 | Estrazione in sottofondo dei candidati; ipotesi separate | Da una conversazione chiusa nascono candidati con fonte precisa; nessuna ipotesi entra in una risposta come fatto |
| 1.4 | Schermata Memorie: ambiti, fonte, stato, ipotesi da confermare | Una persona conferma o scarta un'ipotesi e vede da dove viene ogni ricordo |
| 1.5 | Dimenticare: revoca e propagazione; chat cancellata e ricordo dimenticato sono gesti diversi | Un ricordo revocato sparisce da risposte, derivati e indice; cancellare la chat non lo tocca |
| 1.6 | Scadenze, rinnovi, doppioni | Un ricordo scaduto non viene usato e compare fra i rinnovi proposti |
| 1.7 | Prova di uscita della fase | Sezione 17, riga della fase 1 |

## Fase 2 — Apprendimento

| Passo | Che cosa | Prova che lo chiude |
|---|---|---|
| 2.1 | Correzione con tre scelte: solo questo lavoro, questo cliente, proponi regola di reparto | Le prime due creano subito un ricordo nell'ambito giusto; la terza crea una proposta |
| 2.2 | Proposte e approvazione; regola vecchia «superata» nello storico | Dopo l'approvazione la risposta successiva segue la regola nuova |
| 2.3 | Contraddizioni e cambio di procedura | Un documento nuovo che contrasta una procedura apre un confronto vecchio/nuovo; nessuna promozione automatica |
| 2.4 | Errore confermato diventa caso di prova; blocco di pubblicazione | Una versione dell'agente che fallisce il caso non si pubblica |
| 2.5 | Competenze dell'agente: risultati verificati, errori per gravità, ripetizioni, controllo umano | I contatori si aggiornano dopo un lavoro verificato; nessun permesso cambia da solo |
| 2.6 | Prova di uscita della fase | Sezione 17, riga della fase 2 |

## Fase 3 — Deleghe e attività

| Passo | Che cosa | Prova che lo chiude |
|---|---|---|
| 3.1 | Deleghe e limiti di approvazione | Un capo reparto approva entro il suo limite e viene fermato sopra |
| 3.2 | Condividi un'attività con un collega o un gruppo | Passa solo ciò che è dichiarato; la cronologia della chat non passa |
| 3.3 | Attività fra reparti con approvazione sulla versione esatta | Il preventivo dell'esempio approvato passa fra tre reparti; modificato, chiede una nuova approvazione |
| 3.4 | Attività a orario | Allo scadere dell'autorizzazione va in pausa e chiede di riautorizzare o riassegnare |
| 3.5 | Uscita di un collaboratore | Anteprima degli effetti, conferma, accessi ricalcolati; le chat personali non passano al sostituto |
| 3.6 | Prova di uscita della fase | Sezione 17, riga della fase 3 |

## Fase 4 — Strumenti, computer, difese

| Passo | Che cosa | Prova che lo chiude |
|---|---|---|
| 4.1 | Connettori con l'identità di chi chiede | Un nuovo assunto non ottiene un dato riservato attraverso uno strumento |
| 4.2 | Prova isolata delle parti riusate di Rakazo; browser dedicato dell'agente | Un agente completa un compito su un sito permesso, con pausa e arresto funzionanti |
| 4.3 | Controllo delle istruzioni nascoste in ingresso | Una posta con una riga nascosta viene segnalata e non fa partire l'azione |
| 4.4 | Conferma delle azioni verso l'esterno; controllo in uscita | Un invio verso l'esterno aspetta la conferma; i dati personali in uscita sono segnalati |
| 4.5 | Prova di uscita della fase | Sezione 17, riga della fase 4 |

## Fase 5 — Gateway e costi

| Passo | Che cosa | Prova che lo chiude |
|---|---|---|
| 5.1 | Collegamento al servizio di Koala Gateway (dipende dal lavoro dell'altra chat) | Una richiesta passa dal Gateway con i dati personali coperti |
| 5.2 | Risposte già pronte per le domande ripetute | Una risposta pronta non arriva a chi non poteva vederne le fonti e decade quando cambia una regola |
| 5.3 | Tetto e conteggio dei consumi per azienda e per agente | Superata la soglia arriva l'avviso; il consumo si legge da una schermata |
| 5.4 | Prova di uscita della fase | Sezione 17, riga della fase 5 |

## Fase 6 — Supervisione, Miglioramenti Koala, più aziende

| Passo | Che cosa | Prova che lo chiude |
|---|---|---|
| 6.1 | Supervisione a livelli, con registro degli accessi | Ogni accesso lascia traccia e rispetta il livello scelto dall'azienda |
| 6.2 | Contributo in uscita verso Koala | L'anteprima mostra solo campi fissi; si può non contribuire |
| 6.3 | Catalogo e aggiornamenti in arrivo | Un aggiornamento si prova in bozza e non sovrascrive una procedura locale |
| 6.4 | Ingresso di un'azienda cliente; accesso a tempo del team Koala | Il team Koala entra solo con permesso, a tempo, registrato |
| 6.5 | Database dedicato come opzione | Un'azienda con database dedicato funziona come le altre |
| 6.6 | Prova di uscita della fase | Sezione 17, riga della fase 6 |

## Fase 7 — Messa in rete e pilota

| Passo | Che cosa | Prova che lo chiude |
|---|---|---|
| 7.1 | Account e ambienti definitivi (owner) | Il prodotto risponde dal suo indirizzo |
| 7.2 | Copie ogni 24 ore | Un recupero provato davvero |
| 7.3 | Sorveglianza e avvisi | Un guasto simulato produce l'avviso |
| 7.4 | App per computer | Installata e firmata sui sistemi scelti |
| 7.5 | App per telefono | Pubblicata sui negozi scelti |
| 7.6 | Parere legale e persona per i guasti (owner) | Documento del legale e incarico |
| 7.7 | Primo cliente pilota | Un'azienda vera lavora nel prodotto |

## Ordine e dipendenze

- I passi di una fase si fanno in ordine; 0.7 (grafica) può procedere in parallelo ai passi 0.2-0.6.
- La fase 1 richiede 0.1-0.5. La fase 2 richiede la fase 1 e il passo 0.6.
- La fase 5 dipende dal servizio del Gateway, che non è in questo piano.
- Il passo 0.1b si fa appena l'owner approva il costo del progetto Supabase; da lì ogni passo chiuso viene messo in rete.
