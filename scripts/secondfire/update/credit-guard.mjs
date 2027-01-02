import { query } from "../cutover-lib-database.mjs";

export class RestrictedCreditsError extends Error {}

/** Present when the version from before already knows restricted credit kinds. */
const CREDIT_KINDS = "20270402000000_credit_kinds";

export function requireNoRestrictedCredits(database, read = query, situation = {}) {
  const facts = typeof read === "function" ? situation : (read ?? {});
  const ask = typeof read === "function" ? read : query;
  const applied = Array.isArray(facts.applied) ? facts.applied : [];
  // That version enforces the restrictions itself. A backup restore sets this database aside.
  if (facts.fromBackup || applied.includes(CREDIT_KINDS)) return;
  const [hasKinds] = ask(
    database,
    `SELECT EXISTS (
      SELECT FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'model_credit_lots'
        AND column_name = 'allowedKinds'
    )`,
  );
  if (hasKinds !== "t") return;
  const [hasCredits] = ask(
    database,
    `SELECT EXISTS (
      SELECT FROM public.model_credit_lots
      WHERE "availableMicros" > 0 AND cardinality("allowedKinds") > 0
        AND ("expiresAt" IS NULL OR "expiresAt" > statement_timestamp())
    )`,
  );
  if (hasCredits === "t")
    throw new RestrictedCreditsError(
      "Restricted credits are still spendable. Use them for their permitted services or wait for them to expire before returning. Do not remove the restrictions to proceed.",
    );
}
