// The old image can run these before the trial records its baseline.
import { query } from "../cutover-lib-database.mjs";

export const GRANT_DROP = "20270325000000_drop_computer_allowance_grants";
export const PROOF_DROP = "20270325000000_pilot_login_without_proof";
const grants = GRANT_DROP;
const proof = PROOF_DROP;

export function pendingDrops(known, done) {
  return [grants, proof].filter((name) => known.includes(name) && !done.includes(name));
}

// An old returned record has no earlier step. Check its recorded schema conservatively.
export function returnToClose(drops, previous, accepted) {
  if (!drops.length || !previous) return;
  const needs = previous.needs;
  if (
    !Array.isArray(needs?.tables) ||
    !needs.columns ||
    (drops.includes(grants) &&
      (needs.tables.includes("public.computer_allowance_grants") ||
        Object.keys(needs.columns).some((key) =>
          key.startsWith("public.computer_allowance_grants."),
        ))) ||
    (drops.includes(proof) && Object.hasOwn(needs.columns, "public.pilot_logins.proof"))
  ) {
    if (!accepted)
      throw new Error(
        "Il ritorno precedente richiede dati che queste migrazioni rimuovono. Lasciale in attesa con una versione senza nuove migrazioni oppure, con il consenso del proprietario, aggiungi --end-previous-return a update-check.mjs e update-apply.mjs.",
      );
    console.log(
      "La migrazione chiuderà il ritorno precedente. Per quella versione resterà solo la copia di sicurezza.",
    );
    return previous.folder;
  }
}

export function protectDrops(database, drops) {
  const requireEmpty = (sql, message) => {
    const result = query(
      database,
      `BEGIN READ ONLY;
      SET LOCAL row_security = off;
      SET LOCAL statement_timeout = '10s';
      SELECT NOT EXISTS (${sql});
      ROLLBACK;`,
    );
    if (result.length !== 1 || result[0] !== "t") throw new Error(message);
  };
  if (drops.includes(grants))
    requireEmpty(
      `SELECT FROM public.computer_allowance_grants g WHERE NOT EXISTS (
         SELECT FROM public.billing_audit_events a
         WHERE a.source = 'computer-allowance:' || g.id
           AND a.kind = 'computer_allowance_granted'
           AND a."organizationId" = g."organizationId"
           AND a.details->'amountCents' = to_jsonb(g."amountCents")
       )`,
      "Ci sono concessioni senza un evento contabile corrispondente. Riconciliale prima di aggiornare.",
    );
  if (drops.includes(proof))
    requireEmpty(
      "SELECT FROM public.pilot_logins WHERE proof IS NOT NULL",
      "Ci sono conferme Pilot con una prova salvata. Verifica come conservarle prima di aggiornare.",
    );
}
