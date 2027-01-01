import { query } from "../cutover-lib-database.mjs";

export class RestrictedCreditsError extends Error {}

export function requireNoRestrictedCredits(database, read = query) {
  const [hasKinds] = read(
    database,
    `SELECT EXISTS (
      SELECT FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'model_credit_lots'
        AND column_name = 'allowedKinds'
    )`,
  );
  if (hasKinds !== "t") return;
  const [hasCredits] = read(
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
