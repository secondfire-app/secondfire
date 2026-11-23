import type { MeasureSheet } from "./types.js";

/**
 * More sheets: rules, decisions, quality, two long ones (a search by meaning has to cut them
 * into pieces) and the everyday ones that are noise. Invented.
 */
export const SHEETS_2: readonly MeasureSheet[] = [
  {
    path: "regole/pagamenti.md",
    title: "Pagamenti ai fornitori",
    description: "Quando e come paghiamo.",
    saidBy: "Giulia Serrani",
    saidAt: "2026-01-20",
    body: `- I bonifici partono due volte al mese: il 10 e il 25.
- Una fattura si paga solo se c'è la bolla firmata dal magazzino.
- Gli sconti per pagamento veloce si prendono sempre, se la cassa lo permette.
- Sopra i 20.000 euro il bonifico lo autorizza Elena dal suo telefono.`,
  },
  {
    path: "persone/chi-fa-cosa.md",
    title: "Chi fa che cosa",
    description: "A chi rivolgersi.",
    saidBy: "Elena Ferraguti",
    saidAt: "2026-01-08",
    body: `- Elena Ferraguti: titolare, decide prezzi, assunzioni e investimenti.
- Dario Montanari: acquisti e fornitori.
- Giulia Serrani: amministrazione, banche, paghe.
- Paolo Ruggeri: reparto, turni, manutenzione.
- Sara Bellomo: clienti, offerte, fiere.
- Nicolò Antonelli: qualità, collaudo, certificazioni.

In assenza di Elena firma Giulia, fino a 10.000 euro.`,
  },
  {
    path: "decisioni/2026-10-accordo-barre.md",
    title: "Accordo sulle barre per il 2027",
    description: "Che cosa abbiamo concordato con il nostro fornitore principale.",
    saidBy: "Elena Ferraguti",
    saidAt: "2026-10-30",
    body: `Dopo la richiesta di rincaro di fine settembre abbiamo trattato e chiuso così:

- la lega gialla ci costa 7,10 al chilo dal 3 novembre;
- la cifra non cambia fino a fine gennaio 2027;
- ci impegniamo a ritirarne 40 tonnellate nel 2027, senza multa se restiamo sotto;
- teniamo aperta una seconda strada con un'altra trafileria, per non dipendere da uno solo.

Ha condotto la trattativa Dario.`,
  },
  {
    path: "decisioni/2026-11-listino.md",
    title: "Prezzi di vendita 2027",
    description: "Di quanto alziamo i prezzi l'anno prossimo.",
    saidBy: "Elena Ferraguti",
    saidAt: "2026-11-11",
    body: `Dal 1° gennaio 2027 tutti i prezzi di vendita salgono del 4%.

Chi conferma l'ordine entro il 15 dicembre paga ancora i prezzi del 2026. La comunicazione ai clienti parte il 23 novembre; i due clienti più grandi vengono avvisati prima per telefono da Sara.`,
  },
  {
    path: "decisioni/2026-11-macchina-nuova.md",
    title: "Macchina a cinque assi",
    description: "L'investimento deciso a novembre.",
    saidBy: "Elena Ferraguti",
    saidAt: "2026-11-12",
    body: `Compriamo un centro di lavoro a cinque assi da Meccanica Orobica, per fare in casa i corpi complessi che oggi diamo fuori.

- Valore: 185.000 euro.
- Si paga a rate in cinque anni tramite la banca.
- Arrivo previsto: maggio 2027.
- Va messo dove oggi c'è il magazzino degli attrezzi, che si sposta.`,
  },
  {
    path: "decisioni/2026-10-secondo-turno.md",
    title: "Si lavora anche di pomeriggio",
    description: "La decisione di raddoppiare l'orario del reparto.",
    saidBy: "Elena Ferraguti",
    saidAt: "2026-10-22",
    body: `Da gennaio il reparto lavora su due squadre: una la mattina presto e una fino a sera. All'inizio la seconda squadra usa metà delle macchine.

Servono due operai in più, cercati tramite un'agenzia. Chi lavora nella seconda squadra prende una paga più alta.`,
  },
  {
    path: "qualita/certificazione.md",
    title: "Certificazione di qualità",
    description: "La ISO 9001 e le verifiche dell'ente.",
    saidBy: "Nicolò Antonelli",
    saidAt: "2026-09-01",
    body: `Siamo certificati ISO 9001 dal 2012. L'ente è Certiqua.

- Verifica annuale 2026: giovedì 3 dicembre.
- Prima della verifica vanno chiuse le non conformità aperte.
- I documenti da mostrare stanno nella cartella «Qualità» del server.`,
  },
  {
    path: "qualita/non-conformita-2026.md",
    title: "Non conformità del 2026",
    description: "L'elenco dei problemi di qualità dell'anno.",
    saidBy: "Nicolò Antonelli",
    saidAt: "2026-11-13",
    body: `| Numero | Data | Che cosa | Stato |
| --- | --- | --- | --- |
| NC-07 | 3 settembre | filettature fuori tolleranza su raccordi a gomito | aperta |
| NC-08 | 8 ottobre | guarnizioni che perdono, lotto del fornitore | chiusa |
| NC-09 | 2 novembre | due calibri con la taratura scaduta | aperta |
| NC-10 | 6 novembre | registro della formazione non aggiornato | aperta |`,
  },
  {
    path: "amministrazione/banca.md",
    title: "Banca del Chiese",
    description: "I rapporti con la nostra banca.",
    saidBy: "Giulia Serrani",
    saidAt: "2026-10-09",
    body: `- Conto principale presso la filiale di Borgo Valdifiore.
- Fido di cassa: 200.000 euro dal 1° novembre, al 5,4%.
- Anticipo fatture: fino a 300.000 euro, al 3,9%.
- La banca vuole i conti ogni tre mesi e il bilancio entro aprile.

La direttrice è Ornella Vicari.`,
  },
  {
    path: "amministrazione/scadenze.md",
    title: "Scadenze dell'anno",
    description: "Le date da non dimenticare, mese per mese.",
    saidBy: "Giulia Serrani",
    saidAt: "2026-11-02",
    body: `## Novembre 2026
- 23: lettera ai clienti con i prezzi nuovi.
- 30: scade l'offerta della macchina a cinque assi.
- 30: ultimo giorno per disdire l'impresa di pulizie.

## Dicembre 2026
- 11: seconda consegna a Rubinetterie Solari.
- 15: caparra dello stand in fiera; ultimo giorno per ordinare ai prezzi vecchi.
- 22: ultimo ritiro del corriere.
- 24: inizio della chiusura di fine anno.

## Gennaio 2027
- 4: entrano i due operai nuovi.
- 7: si riapre.
- 11: parte la seconda squadra.
- 14: verifica dell'ente di certificazione.
- 15: primi conti trimestrali alla banca; promemoria per il contratto della corrente.
- 31: ultimo giorno per rinnovare o disdire il contratto della corrente; fine del prezzo fermo delle barre.

## Febbraio 2027
- 1: si parte con il programma nuovo per ordini e magazzino.
- 28: scade il noleggio del muletto piccolo.

## Marzo 2027
- 16-19: fiera a Milano.
- 31: fine della tariffa bloccata della corrente.

## Maggio 2027
- arrivo della macchina a cinque assi; prime consegne dei raccordi a pressare.

## Giugno 2027
- 30: scade il contratto di manutenzione dei torni.`,
  },
  {
    path: "produzione/manuale-reparto.md",
    title: "Manuale del reparto",
    description: "Tutto quello che deve sapere chi lavora in reparto, dall'ingresso all'uscita.",
    saidBy: "Paolo Ruggeri",
    saidAt: "2026-03-18",
    body: `## Prima di cominciare
Si timbra in guardiola e ci si cambia nello spogliatoio. In reparto si entra solo con scarpe antinfortunistiche, occhiali e tappi per le orecchie. I capelli lunghi vanno raccolti. Niente anelli, bracciali o maniche larghe vicino alle macchine.

## Accensione delle macchine
Ogni mattina chi apre accende i compressori, aspetta che la pressione arrivi a 7 bar e solo dopo accende i torni. Ogni tornio fa cinque minuti di riscaldamento a vuoto prima del primo pezzo. Il primo pezzo di ogni lotto si misura per intero e si firma il cartellino.

## Il materiale
Le barre arrivano in fasci da una tonnellata e si scaricano con il carroponte, mai con il muletto. Ogni fascio ha un cartellino con il numero di colata: va conservato e attaccato al cassone dei pezzi finiti. Le barre si tagliano a tre metri per i torni con il caricatore e a un metro e mezzo per gli altri.

## Durante il lavoro
Ogni cinquanta pezzi si controllano le quote principali con il calibro. Se una quota esce dalla tolleranza ci si ferma e si chiama l'attrezzista: non si corregge da soli. Gli utensili per filettare si cambiano ogni 4.000 pezzi, anche se sembrano ancora buoni: il contatore è sul pannello.

## Il truciolo
Il truciolo si toglie solo a macchina ferma, con l'uncino e con i guanti antitaglio. Si mette nei cassoni gialli, separato per metallo: mescolare i metalli fa perdere valore a tutto il cassone. Prima del ritiro il truciolo deve sgocciolare per due giorni sulla griglia.

## Fine turno
Si pulisce la macchina, si svuota la vasca dei trucioli e si compila il foglio di produzione con pezzi buoni, scarti e fermi. I fermi sopra i quindici minuti vanno spiegati. Si spengono prima i torni e poi i compressori.

## Se succede qualcosa
Per un infortunio, anche piccolo, si avvisa subito il capo reparto e si usa la cassetta di primo soccorso vicino alla guardiola. Per un principio di incendio si usa l'estintore più vicino e si dà l'allarme con il pulsante rosso. Il punto di raccolta è nel piazzale davanti al cancello.

## Ordine e pulizia
Il venerdì l'ultima mezz'ora si dedica alla pulizia del reparto. Ogni attrezzo ha il suo posto segnato sul pannello: a fine turno il pannello deve essere completo.`,
  },
  {
    path: "storia/la-nostra-storia.md",
    title: "La nostra storia",
    description: "Da dove veniamo.",
    saidBy: "Elena Ferraguti",
    saidAt: "2025-12-01",
    body: `L'azienda nasce nel 1987, quando Guido Ferraguti apre una piccola torneria con due macchine in un garage di Borgo Valdifiore. Nel 1998 ci si sposta nel capannone di via dell'Artigianato. Nel 2012 arriva la certificazione di qualità e nel 2015 Elena, la figlia, prende la guida dell'azienda.

Oggi facciamo raccordi e valvole in ottone per impianti idraulici e li vendiamo in Italia e in Germania.`,
  },
  {
    path: "persone/compleanni.md",
    title: "Compleanni",
    description: "Per non dimenticare gli auguri.",
    body: `- Elena: 14 febbraio
- Dario: 3 giugno
- Giulia: 27 agosto
- Paolo: 9 novembre
- Sara: 22 aprile
- Nicolò: 30 gennaio

Chi compie gli anni porta i pasticcini in ufficio.`,
  },
  {
    path: "persone/nuovi-arrivi.md",
    title: "Accogliere chi arriva",
    description: "Che cosa fare il primo giorno di una persona nuova.",
    saidBy: "Giulia Serrani",
    saidAt: "2026-02-10",
    body: `1. Consegnare badge, armadietto e divisa.
2. Fare il giro del reparto con il capo reparto.
3. Spiegare le regole di sicurezza e far firmare il foglio.
4. Affiancare la persona a un collega esperto per la prima settimana.
5. Dopo un mese, un colloquio con Paolo per capire come va.`,
  },
  {
    path: "ufficio/sala-riunioni.md",
    title: "Sala riunioni",
    description: "Come si prenota e come si lascia.",
    body: `La sala si prenota dal calendario condiviso. Il lunedì dalle 8:30 alle 9:15 è sempre occupata dalla riunione di direzione.

Chi la usa la lascia in ordine: sedie a posto, finestre chiuse, schermo spento.`,
  },
  {
    path: "ufficio/rete-ospiti.md",
    title: "Rete per gli ospiti",
    description: "Come dare la connessione a chi viene in visita.",
    body: `La rete per gli ospiti si chiama «Valdifiore-Ospiti». La parola d'accesso cambia ogni mese e si chiede in segreteria. Gli ospiti non vedono i nostri computer né le stampanti.`,
  },
  {
    path: "ufficio/come-arrivare.md",
    title: "Come arrivare",
    description: "Indicazioni per clienti e trasportatori.",
    body: `Siamo in via dell'Artigianato 14, a Borgo Valdifiore. Dall'autostrada si esce a Desenzano e si seguono le indicazioni per la zona artigianale: sono dodici minuti.

I camion entrano dal secondo cancello. Il ricevimento merci è aperto la mattina.`,
  },
  {
    path: "ufficio/numeri-utili.md",
    title: "Numeri utili",
    description: "Chi chiamare quando qualcosa non va.",
    body: `- Elettricista: Impianti Zeni.
- Idraulico: Termoidraulica Sala.
- Tecnico dei computer: Informatica Sirmione.
- Allarme e telecamere: Sicur Garda.
- Compressori: Aria Service.
- Condizionatori e caldaia: Clima Benaco.

I numeri di telefono sono nella rubrica condivisa.`,
  },
  {
    path: "produzione/pulizia-fine-turno.md",
    title: "Pulizia di fine turno",
    description: "La lista da seguire prima di andare via.",
    saidBy: "Paolo Ruggeri",
    saidAt: "2026-03-18",
    body: `- Soffiare la macchina con l'aria, mai verso i colleghi.
- Svuotare la vasca dei trucioli nel cassone giusto.
- Passare lo straccio sui vetri del riparo.
- Rimettere gli attrezzi sul pannello.
- Segnare sul foglio se manca qualcosa.`,
  },
  {
    path: "eventi/cena-di-natale.md",
    title: "Cena di Natale",
    description: "Dove e quando, anno per anno.",
    body: `- 2024: Trattoria del Ponte, 41 persone.
- 2025: Agriturismo Le Vigne, 46 persone.
- 2026: Agriturismo Le Vigne, venerdì 18 dicembre.

Le adesioni si raccolgono entro fine novembre.`,
  },
] as const;
