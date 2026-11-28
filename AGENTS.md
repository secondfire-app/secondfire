# Istruzioni per gli agenti

## 1. Lettura iniziale

Leggi con OpenKnowledge, `cwd` uguale alla radice di questo progetto: `wiki/OVERVIEW.md`, `wiki/STATO.md`, `wiki/lezioni.md`.

## 2. Verifica tecnica

Verifica ogni fatto tecnico nel codice prima di considerarlo confermato. La wiki dice dove siamo, il codice dice com'è.

## 3. Processo di lavoro

Il bot `Koala Coordinator` prende il posto della chat `/director` ed è l'unica guida di questo progetto: mai lui e una chat orchestratrice insieme (decisione dell'owner del 27/11/2026, «Un coordinatore per ogni progetto», in `wiki/decisioni.md` di Director). I bot Koala Update, Koala Research e Koala Server lavorano sotto di lui. Le regole comuni in vigore stanno in `/Users/matteolavoro/orca/director/AGENTS.md`: leggile lì, non copiarle qui. La memoria del progetto sta in questa wiki: la scrive il bot Curator, solo con OpenKnowledge. Chi ha un fatto, una decisione o una lezione da registrare la mette nella cassetta del progetto: `python3 /Users/matteolavoro/orca/director/.grok/skills/director/scripts/director.py cassetta segnala --progetto koala-manager …`.

## 4. Dove sta il codice

Il ramo `main` contiene impianto, wiki, design e piano. Il prodotto è una copia adattata di Rakazo (Apache-2.0) e vive nel ramo `matteoeusebi/koala-manager-fork`, con un suo `AGENTS.md` che vale per chi lavora lì. Portare il prodotto su `main` è una decisione dell'owner, non ancora presa.

## 5. Regole di questo repository

- Niente segreti nel codice: le chiavi arrivano solo da variabili d'ambiente; `.env` è ignorato da git.
- Testo visibile in italiano e identificatori in inglese.
- Nessuno scrive `wiki/**` tranne Curator. Orchestratore, costruttori e revisori consegnano il testo nella cassetta del progetto.
- Solo dati inventati finché le richieste non passano da Koala Gateway.
- Nessun push su `main`, con una sola eccezione decisa dall'owner il 14/11/2026: i commit che toccano soltanto pagine sotto `wiki/` (la memoria del progetto), fatti dal salvataggio automatico di OpenKnowledge o da Curator, e che non pubblicano il prodotto. Codice, configurazioni e ogni altro file passano sempre da una PR.
- Merge solo via PR autorizzata dall'owner.
