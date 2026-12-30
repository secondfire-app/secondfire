// The old image can run these before the trial records its baseline.
import { query } from "./cutover-lib-database.mjs";

const grants = "20270325000000_drop_computer_allowance_grants";
const proof = "20270325000000_pilot_login_without_proof";

export function pendingDrops(known, done) {
  return [grants, proof].filter((name) => known.includes(name) && !done.includes(name));
}

export function protectDrops(database, drops, last) {
  if (!drops.length) return;
  const previous = last?.phase === "returned" ? last.earlier : last;
  if (previous?.phase === "open") {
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
    )
      throw new Error(
        "Il ritorno precedente non è garantito. Verifica lo schema richiesto prima di aggiornare.",
      );
  }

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
