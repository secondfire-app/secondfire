import { query } from "../cutover-lib-database.mjs";
import { migrationsOfImage } from "../cutover-lib-version.mjs";

export class RestrictedCreditsError extends Error {}

/** Present when the version from before already knows restricted credit kinds. */
const CREDIT_KINDS = "20270402000000_credit_kinds";

export function requireNoRestrictedCredits(
  database,
  { from, fromBackup } = {},
  { read = query, migrations = migrationsOfImage } = {},
) {
  if (fromBackup) return;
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
  // A return keeps finished migrations even when the previous image does not know them.
  if (hasCredits === "t" && !(from && migrations(from).has(CREDIT_KINDS)))
    throw new RestrictedCreditsError(
      "Restricted credits are still spendable. Use them for their permitted services or wait for them to expire before returning. Do not remove the restrictions to proceed.",
    );
}
