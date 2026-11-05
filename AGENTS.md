# Istruzioni per gli agenti

## 1. Lettura iniziale

Leggi `wiki/OVERVIEW.md`, poi `wiki/STATO.md` se esiste.

## 2. Verifica tecnica

Verifica ogni claim tecnico nel codice prima di considerarlo confermato.

## 3. Processo di lavoro

Il processo di lavoro sta nella wiki del director: `/Users/matteolavoro/orca/director/wiki/how-we-work.md`. Leggilo lì; non copiarlo in questo repository.

## 4. Regole di questo repository

- Niente segreti nel codice: le chiavi arrivano solo da variabili d'ambiente; `.env` è ignorato da git.
- Testo visibile in italiano e identificatori in inglese.
- Nessuna scrittura di `wiki/**` da parte dei costruttori senza mandato del director.
- Nessuna scelta di stack finché il documento di design non è approvato dall'owner.
- Nessun push su `main`.
- Merge solo via PR autorizzata dall'owner.
