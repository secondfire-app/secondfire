# Incarico — Passo 0.2: aspetto del prodotto e officina degli agenti

Sei il costruttore. Lavori solo in questo spazio di lavoro, sul ramo `matteoeusebi/koala-manager-fase0-fondamenta`, sopra il passo 0.1 già chiuso (commit `64371e1` o successivo).

## Letture

- `docs/design/2026-11-13-prodotto-completo.md`: sezioni 4, 5, 11, 13, 14 e 17.
- `docs/plans/2026-11-13-piano-a-fasi.md`: questo incarico è il passo 0.2.
- `docs/reports/2026-11-13-fase-0-1-fondamenta.md`: che cosa esiste già, comprese le correzioni dopo la rilettura di sicurezza.
- `designs/fase0-schermate/`: `tokens.json` (colori, caratteri, spaziature, raggi, bordi), `note.txt` (scelte e regole), `exports/*.png` (le schermate disegnate; guardale). I PNG sono locali e ignorati da git: non aggiungerli al repository.
- `README.md` e il codice esistente: stesso stile, stessi comandi.

Il motore dei contenitori è Colima; Supabase gira in locale come nel passo 0.1. Non installare software di sistema.

## Parte A — Residui di sicurezza del passo 0.1

Piccoli, ma vanno chiusi prima del resto. Per ognuno: prima la prova che fallisce, poi la correzione. Cambi allo schema in una migrazione nuova; non modificare le migrazioni esistenti.

1. **Password senza invito accettato.** `choosePassword` (`apps/web/src/app/invito/actions.ts`) e la pagina `/invito/password` controllano solo il segnaposto, non l'accettazione. Regola: una persona può scegliere la prima password solo se ha almeno un'appartenenza a un'azienda. Quando un invito viene revocato e la persona invitata non ha altre appartenenze né altri inviti in attesa, il suo utente di accesso mai confermato viene eliminato. Correggi il commento che dice il contrario. Prove: invito revocato, poi `/invito/password` rifiuta; l'utente orfano non esiste più.
2. **Segnaposto che resta.** Se la cancellazione del segnaposto in `private.pending_passwords` fallisce, la persona si vede richiedere di nuovo la password. Rendi la cancellazione affidabile (per esempio un trigger su `auth.users` quando cambia la password) e idempotente. Prova: dopo la prima password il segnaposto non esiste, e un invito successivo non chiede una password nuova.
3. **Corsa sul capo reparto.** `guard_department_head` non blocca la riga dell'appartenenza: due operazioni contemporanee (retrocessione a `member` e nomina a capo) possono lasciare un capo con ruolo `member`. Blocca la riga giusta. Prova con richieste concorrenti.
4. **Messaggio sbagliato.** Retrocedere a `member` chi guida un reparto oggi mostra il messaggio della nomina. Codice e messaggio distinti: «Togli prima l'incarico di capo reparto».
5. **Prova di copertura delle regole.** Oggi riconosce solo `true` scritto alla lettera. Deve fallire per ogni regola il cui `USING` o `WITH CHECK` non richiama la funzione di appartenenza o di ruolo né `auth.uid()`, salvo un elenco esplicito e motivato.
6. **Prove mancanti.** Rimuovere dall'azienda una persona che guida un reparto riesce e toglie le sue assegnazioni; retrocedere a `member` dopo aver tolto l'incarico di capo riesce; un nuovo invito a un utente già confermato non crea il segnaposto; le due rimozioni contemporanee di titolari lasciano ancora un titolare.

Non fanno parte di questo incarico, perché si chiudono alla messa in rete: conferma dell'email, protezione del collegamento `auth/confirm`, prova a tempo di `secure_password_change`.

## Parte B — Aspetto

Applica i disegni alle schermate che esistono già.

1. Porta i valori di `designs/fase0-schermate/tokens.json` nel tema dell'app (variabili del tema di Tailwind e dei componenti). Nessun colore, raggio o misura scritto a mano nei componenti. Carattere Geist dal pacchetto ufficiale per Next.js, senza richieste a servizi esterni durante l'uso.
2. Rifai secondo i PNG: accesso (`f0-01`), accettazione dell'invito (`f0-01b`), guscio con barra laterale (`f0-02`), Azienda (`f0-03`). I dati nei disegni sono inventati: la struttura conta, non i nomi.
3. Le voci Agenti, Prove e Tracce compaiono nella barra solo a chi ha il permesso di gestire gli agenti (parte C). Chat, Stanze e Documenti restano segnaposto «In arrivo» nello stile nuovo.
4. Nessun punto di separazione «·» nei testi. Solo tema chiaro. Larghezze sotto quella da computer: usabile, senza scorrimento orizzontale della pagina.
5. Ogni schermata ha gli stati vuoto, caricamento ed errore, e si usa da tastiera con il fuoco visibile.

Dopo averle costruite, apri le schermate in un browser, fai una cattura e confrontala con il PNG corrispondente. Annota nel rapporto le differenze rimaste.

## Parte C — Officina degli agenti

Riferimento visivo: `exports/f0-04-agenti.png`. Riferimento di progetto: sezione 5.

### Dati

- `agents`: `company_id`, nome, ruolo in una riga, descrizione breve, origine (`standard`, `adapted`, `custom`; in questo passo si creano solo `custom`), chi l'ha creato, date.
- `agent_versions`: `company_id`, agente, numero progressivo per agente, istruzioni (testo), livello di modello richiesto (`standard` o `advanced`), stato (`draft`, `published`, `previous`), nota di cambiamento, chi l'ha creata, quando è stata pubblicata e da chi.

Regole imposte dal database, non solo dalle schermate:

1. Un agente ha al massimo una versione `published` e al massimo una `draft`.
2. Una versione `published` o `previous` non si modifica più: istruzioni, livello e nota sono immutabili. Per cambiare si crea una bozza nuova, che parte come copia della pubblicata.
3. Pubblicare una bozza la rende `published` e porta a `previous` quella che lo era. Tutto in una sola transazione.
4. Ritirare riporta a `published` una versione `previous` scelta e porta a `previous` quella attuale. Le versioni non si cancellano mai.
5. Un agente senza versione pubblicata non è visibile a chi non gestisce gli agenti.
6. La pubblicazione passa da un solo punto del database, una funzione che decide se la versione può uscire. In questo passo consente sempre. Il banco di prova del passo 0.6 si aggancerà lì: scrivila perché sia facile aggiungere il controllo.

### Permessi

- Nuovo permesso per appartenenza: gestire gli agenti. Il titolare lo ha sempre. Titolare e amministratore lo concedono e lo tolgono agli altri dalla schermata Azienda. L'amministratore non lo ha per il solo fatto di essere amministratore: è un ruolo tecnico, non sui contenuti (progetto, sezione 14).
- Chi gestisce gli agenti: crea agenti, crea e modifica bozze, pubblica, ritira, legge tutte le versioni e le istruzioni.
- Gli altri membri dell'azienda: leggono solo nome, ruolo e descrizione degli agenti che hanno una versione pubblicata. Mai le istruzioni, mai le bozze, nemmeno attraverso le API del database.
- Separazione fra aziende come nel passo 0.1, su entrambe le tabelle e sulle funzioni.

### Schermate

- **Agenti:** elenco a sinistra, scheda a destra, tutto in una pagina. Scheda: nome, ruolo, descrizione, istruzioni della bozza con salvataggio, livello di modello, elenco delle versioni con stato, nota e data, bottoni Pubblica e Ritira con conferma.
- Sezioni «Documenti assegnati» e «Prove» presenti nella scheda come segnaposto «In arrivo».
- Nuovo agente: nome e ruolo bastano per partire; nessun'altra configurazione obbligatoria.
- Azienda: nella riga di ogni persona, l'interruttore del permesso di gestire gli agenti.
- Testi in italiano, senza gergo: «bozza», «pubblicata», «precedente».

### Limiti di questo passo

Niente chat, documenti, prove, tracce, modelli, catalogo Koala. Non chiamare alcun modello. Non costruire nulla dei passi 0.3 e successivi.

## Prove richieste

1. Separazione fra aziende e copertura delle regole estese alle tabelle nuove, compreso l'utente presente in due aziende.
2. Permessi: un membro senza permesso non crea agenti, non legge istruzioni né bozze (chiamando direttamente le API del database con il suo accesso), non pubblica; un amministratore senza permesso neppure; solo titolare e amministratore concedono il permesso; un membro non lo concede a se stesso.
3. Regole delle versioni: una sola pubblicata, una sola bozza, versioni pubblicate immutabili anche con una chiamata diretta, pubblicazione e ritiro atomici (con richieste contemporanee resta una sola pubblicata), nessuna cancellazione.
4. Percorso nel browser, che è la prova di uscita del passo: chi gestisce gli agenti crea un agente, salva la versione 1 e la pubblica, crea la versione 2 e la pubblica, torna alla versione 1; un collega senza permesso non vede la voce Agenti e vede l'agente solo per nome e ruolo.
5. Unità sulle regole nuove di `packages/core`, copertura di almeno l'80% su quel pacchetto.
6. Le prove del passo 0.1 restano tutte verdi.

## Regole di codice e divieti

Le stesse del passo 0.1: file piccoli, dati immutabili, errori espliciti, validazione con schema a ogni confine, nessun segreto nel repository, nomi di tabelle e colonne in inglese, testi in italiano, solo dati inventati.

- Nessun account, servizio in rete, chiave, acquisto. Nessun push, merge o pull request.
- Non toccare `wiki/`, `AGENTS.md`, `CLAUDE.md`, `docs/design/`, `docs/plans/`, `designs/`.
- Se una decisione non coperta dall'incarico cambia il modello dei dati o i permessi, chiedi a chi guida.

## Consegna

1. Commit convenzionali sul ramo; `git status` pulito. Se un comando modifica solo un file generato come `apps/web/next-env.d.ts`, ripristinalo.
2. Rapporto in `docs/reports/2026-11-13-fase-0-2-officina.md`: che cosa hai costruito per parte A, B e C; ogni comando eseguito (`pnpm lint`, `typecheck`, `test`, `test:db`, `test:e2e`, `build`, `db:reset`) con codice di uscita e conteggi letti dall'uscita vera; le differenze rimaste rispetto ai PNG; che cosa non hai fatto o non hai potuto provare. Un'uscita diversa da zero significa passo non chiuso.
3. Lascia Supabase come l'hai trovato e nessun server di sviluppo in ascolto.
4. Chiudi il compito riportando esito, conteggi e SHA dell'ultimo commit.
