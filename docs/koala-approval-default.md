# Permessi iniziali di Koala

`KOALA_DEFAULT_APPROVAL_MODE` accetta `ask` e `auto`. API e worker controllano il valore all'avvio; un valore diverso impedisce l'avvio. Il valore assente o vuoto conserva il comportamento precedente: Auto.

Con `ask`, una persona senza preferenza salvata parte da Chiedi. La scelta salvata nell'account o nello spazio prevale sempre. Le impostazioni permettono ancora di scegliere Chiedi, Auto e Mai chiedere. Non serve una migrazione; nessuna preferenza viene riscritta.

I tre file Compose di base passano la variabile ad API e worker. Impostare lo stesso valore nei due processi se vengono avviati separatamente.

Il worker registra all'avvio il modo predefinito effettivo, senza registrare altri valori dell'ambiente. La variabile è documentata anche in `.env.example`.

I riassunti sono deliberatamente limitati:

- `send_email`: solo con `to`, `subject` e `text` espliciti e `cc` facoltativo. Mostrano tutti i destinatari, distinti per campo, l'oggetto e fino a 240 caratteri di testo. Qualunque altro argomento, incluso `inReplyTo`, fa usare la scheda precedente. Ccn e allegati non fanno parte dello schema interno: non sono stati aggiunti allo strumento.
- `delete_email`: tutti gli identificativi di `ids`, con l'avviso «Non si può annullare». Argomenti aggiuntivi o non validi fanno usare la scheda precedente.

Le altre chiamate, inclusi `web_fetch`, `service_call`, `paid_request` e tutti gli strumenti MCP e connettori, mantengono la scheda precedente. Le viste specifiche degli acquisti e delle modifiche alle istruzioni restano invariate.

Quando il riassunto è disponibile, il titolo viene tradotto dal catalogo. Ogni campo dell'email ha un'etichetta; controlli, a capo, direzioni del testo e caratteri invisibili vengono sostituiti con spazi. Dopo la pulizia, ogni sequenza di spazi viene ridotta a uno spazio solo. I segreti vengono oscurati prima di tagliare il testo. Il taglio avviene dopo 240 punti di codice del testo pulito e riporta dal catalogo quanti punti di codice restano, per esempio «… (42 caratteri omessi dal riassunto)». Gli argomenti completi restano sotto il riassunto, con il formato e il limite precedenti.

I riassunti hanno versione 2: i messaggi precedenti restano leggibili, ma i riassunti senza versione non vengono mostrati perché potevano contenere deduzioni. Anche i riassunti salvati di tipo strumento vengono ignorati: la scheda mostra il titolo e gli argomenti originali. Le regole e l'ordine delle approvazioni non cambiano.
