// Print one transaction for psql -X -v ON_ERROR_STOP=1. Never connect implicitly.
import { readFileSync } from "node:fs";

const migration = "20270309000000_secondfire_database";
const sql = readFileSync(
  new URL(`../../packages/secondfire/migrations/${migration}/migration.sql`, import.meta.url),
  "utf8",
);
const direction = "backwards constant boolean := false;";
if (!sql.includes(direction) || !sql.trimEnd().endsWith("COMMIT;")) {
  throw new Error("Unexpected migration format; cannot generate rollback");
}
process.stdout.write(
  sql.replace(direction, "backwards constant boolean := true;").replace(
    /COMMIT;\s*$/,
    `
DO $history$
DECLARE changed integer;
BEGIN
  UPDATE public._prisma_migrations SET rolled_back_at = now()
  WHERE migration_name = '${migration}' AND rolled_back_at IS NULL AND finished_at IS NOT NULL;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 1 THEN RAISE EXCEPTION 'Expected one completed database rename, found %', changed; END IF;
END
$history$;
COMMIT;
`,
  ),
);
