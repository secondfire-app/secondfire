# Permessi iniziali di Koala

`KOALA_DEFAULT_APPROVAL_MODE` accetta `ask` e `auto`. API e worker controllano il valore all'avvio; un valore diverso impedisce l'avvio. Il valore assente o vuoto conserva il comportamento precedente: Auto.

Con `ask`, una persona senza preferenza salvata parte da Chiedi. La scelta salvata nell'account o nello spazio prevale sempre. Le impostazioni permettono ancora di scegliere Chiedi, Auto e Mai chiedere. Non serve una migrazione; nessuna preferenza viene riscritta.

I tre file Compose di base passano la variabile ad API e worker. Impostare lo stesso valore nei due processi se vengono avviati separatamente.

Le richieste riconosciute mostrano un riassunto ricavato dagli argomenti effettivi. Le email riportano destinatari, oggetto e fino a 240 caratteri di testo; le cancellazioni avvertono che non si possono annullare. L'elenco degli argomenti e le regole di approvazione restano quelli precedenti. I testi del riassunto vengono tradotti dal client; i segreti vengono oscurati prima di tagliare il testo.

`service_call` identifica il servizio ma non fornisce il sito: in questo caso il riassunto dice «Invia dati al servizio <identificatore>». I connettori senza un nome che permetta di ricavare il server mantengono la scheda precedente. Nessun sito o server viene dedotto da un modello.
