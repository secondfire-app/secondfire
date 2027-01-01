// The two March 25 removals may stay waiting while a later update runs other
// migrations. Every other name left out of the list is still refused.
//
// A migration depends on one of those removals when its SQL, with comments
// removed, names the object that removal deletes:
// - computer_allowance_grants, for the grant-table removal
// - both pilot_logins and proof, for the proof-column removal
//
// That is enough because those migrations only remove that table and that
// column. The proof migration also rewrites pilot_new_yes so it stops
// assigning proof. A statement that never names those objects cannot need
// them to be gone. A statement that names them is refused: the text cannot
// tell a use of the object that is still there from an assumption that the
// removal already ran. The trial copy still runs every accepted migration.
import { docker } from "../cutover-lib.mjs";
import { GRANT_DROP, PROOF_DROP } from "./update-lib-drops.mjs";

export const KEPT_WAITING = [GRANT_DROP, PROOF_DROP];

/** The held names when every one is one of the two March 25 removals. */
export function keptWaiting(held) {
  if (!held?.length || held.some((name) => !KEPT_WAITING.includes(name))) return null;
  return [...held].sort();
}

/** Drop names in `waiting` that this SQL needs to have already run. */
export function dependsOnWaiting(sql, waiting) {
  const text = stripSqlComments(sql);
  const hits = [];
  if (waiting.includes(GRANT_DROP) && /\bcomputer_allowance_grants\b/i.test(text))
    hits.push(GRANT_DROP);
  if (
    waiting.includes(PROOF_DROP) &&
    /\bpilot_logins\b/i.test(text) &&
    /\bproof\b/i.test(text)
  )
    hits.push(PROOF_DROP);
  return hits;
}

/** What the owner can still undo, once the trial has accepted this path. */
export function keptReturnLines(earlier) {
  return [
    earlier
      ? "Il ritorno alla versione in uso resta aperto. Il ritorno ancora precedente non viene chiuso: la tabella delle concessioni e la colonna proof restano, quindi quel ritorno resta possibile."
      : "Il ritorno alla versione in uso resta aperto. Nel registro non c'è un ritorno ancora precedente.",
    "--end-previous-return non è attivo. Resta una scelta a parte, solo se il proprietario vuole eseguire queste due rimozioni.",
  ];
}

/**
 * The SQL of named migrations inside an image. Names are restricted to the
 * migration directory form, and the files are the ones the image will run.
 */
export function sqlOfImage(image, names) {
  if (!names.length) return {};
  for (const name of names)
    if (!/^[0-9]+_[a-z0-9_]+$/.test(name))
      throw new Error("A migration name is not one this check can read.");
  const script = `cd /app/packages/db/prisma/migrations || exit 1
for name do
  printf '\\036%s\\n' "$name"
  cat -- "$name/migration.sql" || exit 1
  printf '\\n'
done`;
  const result = docker([
    ...["run", "--rm", "--pull", "never", "--network", "none", "--entrypoint", "sh", image, "-c"],
    script,
    "sh",
    ...names,
  ]);
  if (result.status !== 0)
    throw new Error(`The migrations inside the image ${image} cannot be read.`);
  const sql = {};
  let name = "";
  let chunk = [];
  const take = () => {
    if (name) sql[name] = chunk.join("\n");
  };
  for (const line of result.stdout.split("\n")) {
    if (line.startsWith("\x1e")) {
      take();
      name = line.slice(1);
      chunk = [];
    } else chunk.push(line);
  }
  take();
  const missing = names.filter((item) => sql[item] === undefined);
  if (missing.length)
    throw new Error(`The migrations inside the image ${image} cannot be read.`);
  return sql;
}

/** Comments go away. Text inside quotes stays, so a name there still counts. */
function stripSqlComments(sql) {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const rest = sql.slice(i);
    const dollar = /^\$([A-Za-z0-9_]*)\$/.exec(rest);
    if (dollar) {
      const end = sql.indexOf(dollar[0], i + dollar[0].length);
      if (end < 0) return out + rest;
      out += sql.slice(i, end + dollar[0].length);
      i = end + dollar[0].length;
      continue;
    }
    const quoted =
      sql[i] === "'" ||
      ((sql[i] === "E" || sql[i] === "e") && sql[i + 1] === "'") ||
      sql[i] === '"';
    if (quoted) {
      const quote = sql[i] === "'" || sql[i] === '"' ? sql[i] : "'";
      const start = i;
      i += quote === sql[i] ? 1 : 2;
      while (i < sql.length) {
        if (sql[i] === quote) {
          if (quote === "'" && sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      out += sql.slice(start, i);
      continue;
    }
    if (sql.startsWith("--", i)) {
      const end = sql.indexOf("\n", i);
      i = end < 0 ? sql.length : end;
      out += " ";
      continue;
    }
    if (sql.startsWith("/*", i)) {
      const end = sql.indexOf("*/", i + 2);
      i = end < 0 ? sql.length : end + 2;
      out += " ";
      continue;
    }
    out += sql[i];
    i += 1;
  }
  return out;
}
