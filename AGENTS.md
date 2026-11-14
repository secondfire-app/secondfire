# Istruzioni per gli agenti

## 1. Lettura iniziale

Leggi con OpenKnowledge, `cwd` uguale alla radice di questo progetto: `wiki/OVERVIEW.md`, `wiki/STATO.md`, `wiki/lezioni.md`.

## 2. Verifica tecnica

Verifica ogni fatto tecnico nel codice prima di considerarlo confermato. La wiki dice dove siamo, il codice dice com'è.

## 3. Processo di lavoro

Questo progetto ha una chat orchestratrice sua, aperta in questa cartella con `/director`. Il regolamento comune sta in `/Users/matteolavoro/orca/director/wiki/regolamento.md`: leggilo lì, non copiarlo qui. La memoria del progetto sta in questa wiki e si scrive solo con OpenKnowledge.

## 4. Dove sta il codice

Il ramo `main` contiene impianto, wiki, design e piano. Il prodotto è una copia adattata di Rakazo (Apache-2.0) e vive nel ramo `matteoeusebi/koala-manager-fork`, con un suo `AGENTS.md` che vale per chi lavora lì. Portare il prodotto su `main` è una decisione dell'owner, non ancora presa.

## 5. Regole di questo repository

- Niente segreti nel codice: le chiavi arrivano solo da variabili d'ambiente; `.env` è ignorato da git.
- Testo visibile in italiano e identificatori in inglese.
- La wiki la scrive la chat orchestratrice. Un costruttore o un revisore non scrive `wiki/**`: consegna un rapporto.
- Solo dati inventati finché le richieste non passano da Koala Gateway.
- Nessun push su `main`, con una sola eccezione decisa dall'owner il 14/11/2026: i commit che toccano soltanto pagine sotto `wiki/` (la memoria del progetto), fatti dal salvataggio automatico di OpenKnowledge o dalla chat orchestratrice. Codice, configurazioni e ogni altro file passano sempre da una PR.
- Merge solo via PR autorizzata dall'owner.
