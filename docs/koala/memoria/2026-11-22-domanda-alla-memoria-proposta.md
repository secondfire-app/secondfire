# Proposta: la domanda alla memoria, nella pagina «Memoria» (22/11/2026)

Proposta per le persone, legata alla misura della memoria (`2026-11-22-misura-rapporto.md`). Niente è costruito: questa pagina dice dove metterla, che cosa restituisce e chi vede che cosa. Libro e rete non cambiano.

## Che cosa ha chiesto l'owner

Una domanda scritta come viene, per esempio «Sappiamo quanto ci costano le materie prime?», e Koala trova la fonte dove se ne è parlato, anche senza la parola esatta.

## Dove

Nella pagina «Memoria», in alto, sopra la scelta fra libro e rete: un campo solo, «Chiedi alla memoria». Il campo «Cerca nei fogli» resta dov'è e continua a filtrare i fogli; la ricerca della rete resta sui titoli.

- Sul telefono il campo sta in cima alla pagina e i risultati si aprono a tutta pagina, con «indietro» che torna al libro o alla rete com'erano.
- Sul computer i risultati si aprono in un pannello a destra, senza coprire libro e rete.
- La stessa domanda si può fare a un agente in chat: l'agente usa lo stesso punto di ricerca e mostra le stesse fonti.

## Che cosa restituisce

1. **Una risposta breve**, due o tre frasi, scritta solo con quello che sta nelle fonti aperte. Ogni numero porta la sua data: «7,10 euro al chilo dal 3 novembre».
2. **Da 3 a 5 fonti**, ognuna con:
   - il deposito (chat, foglio, appunti di un agente, pratica);
   - la data;
   - chi l'ha detto o scritto;
   - il frammento, con le parole che rispondono;
   - un collegamento diretto: al messaggio dentro la chat, al foglio, al fatto della pratica.
3. **«Superato»** accanto a una fonte che dice un valore vecchio, con il collegamento a quella che lo sostituisce. Il foglio del fornitore rimasto a 7,35 si vede, ma segnato.
4. **«Le fonti non sono d'accordo»** quando due fonti valide dicono cose diverse: si mostrano tutte e due, come nella memoria della pratica.
5. **«Non ne abbiamo parlato»** quando è così, detto chiaro. Sotto, al massimo tre argomenti vicini che invece ci sono («Si è parlato del prezzo dell'ottone e dell'acciaio»), senza far passare un argomento vicino per la risposta.

Che cosa non fa: non riassume senza fonti, non risponde con ciò che il modello sa per conto suo, non mostra una fonte che non ha aperto.

## Permessi

La ricerca gira con i permessi della persona che chiede. Una fonte che la persona non può aprire non compare, non conta e non viene nominata: nemmeno «ci sono altri 2 risultati che non puoi vedere».

| Deposito                              | Regola da usare                                                                                                                                                                                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chat                                  | Le stesse righe che danno la lettura intera di una chat (`koala_chats_access_rows`, `full_history`): le proprie chat, quelle condivise con la persona, i gruppi che vede. Mai le chat private di altri, nemmeno per il titolare, a meno che la regola dello spazio non lo preveda già oggi. |
| Appunti degli agenti nati in una chat | `koalaUseRecordWhere` in `packages/db/src/koala-use-records.ts`: un appunto con origine in una chat si vede solo se la persona legge per intero quella chat. Gli appunti comuni si vedono come oggi.                                                                                        |
| Pratiche                              | Le barriere delle pratiche (`readablePractice`, le pratiche del lavoro in corso): fatti, passaggi ed episodi solo delle pratiche che la persona può leggere; i fatti superati e revocati restano fuori come oggi.                                                                           |
| Fogli                                 | Chi vede la pagina «Memoria» vede i fogli, come oggi.                                                                                                                                                                                                                                       |

Per un agente vale la stessa cosa con i permessi del lavoro in corso: la persona che ha chiesto, la chat in cui è, le pratiche legate a quel lavoro.

Nella misura i permessi del punto unico sono provati con i lettori che il caso dà a ogni chat: una persona non trova la chat privata di un'altra, e gli appunti di una chat seguono la chat (`measure.test.ts`). Con le regole vere del database vanno riprovati quando si costruisce.

## Che cosa serve prima di costruirla

- La parte 2 della misura: la ricerca per parole da sola trova il 45% delle fonti e lo 0% quando la domanda usa parole diverse. Senza ricerca per significato questa funzione non mantiene la promessa.
- Un modo affidabile di dire «non ne abbiamo parlato»: il punteggio della ricerca per parole non lo sa fare.
- La scelta di chi scrive la risposta breve: un modello, quindi una chiamata che passa da Koala Gateway come le altre.
