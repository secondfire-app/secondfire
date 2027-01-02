// Six removals may stay waiting while a later update runs other migrations.
// Every other name left out of the list is still refused. A subset of the six
// is allowed, so a database that already applied the older four still works.
//
// 20270320000002_secondfire_callback_rule and 20270320000003_retire_tasks wait
// together or run together. The second validates the foreign key the first
// creates. One applied and one held, or exactly one of them in the runs, stops.
//
// A migration depends on one of those removals when its SQL, with comments
// removed, names an object that removal deletes. The words runs, routines,
// proof, tasks and prompt by themselves do not count: 20270330010000_secondfire_result_audience
// adds a nullable column on runs and a BEFORE DELETE trigger on routines, and
// the compatibility triggers stay. Naming computer_allowance_grants, both
// pilot_logins and proof, the legacy AI objects, the legacy routine columns
// and triggers, or the task bridge does count. While the proof removal waits,
// CREATE [OR REPLACE] FUNCTION pilot_new_yes counts too, including
// public.pilot_new_yes and "pilot_new_yes", because that removal replaces the
// function and would overwrite a later definition. Other spellings do not.
//
// The trial copy still runs every accepted migration.
import { docker, listed } from "../cutover-lib.mjs";
import { query } from "../cutover-lib-database.mjs";
import { applied, waitingOn } from "../update-lib-database.mjs";
import { GRANT_DROP, PROOF_DROP } from "./update-lib-drops.mjs";

export const AI_DROP = "20270319000001_drop_ai_data_legacy";
export const ROUTINE_DROP = "20270319010001_drop_routine_trigger_columns";
export const CALLBACK_RULE = "20270320000002_secondfire_callback_rule";
export const RETIRE_TASKS = "20270320000003_retire_tasks";

export const KEPT_WAITING = [
  AI_DROP,
  ROUTINE_DROP,
  CALLBACK_RULE,
  RETIRE_TASKS,
  GRANT_DROP,
  PROOF_DROP,
];

/** Recorded after 0.50.0. They may be waiting. They are not part of the allowed hold. */
export const LATER_WAITING = [
  "20270329000000_drop_billing_entry_service_kind",
  "20270329000001_secondfire_home_send_guard",
];

const AI_OBJECTS = [
  "ai_data_consents",
  "ai_data_declines",
  "project_ai_decision",
  "import_ai_decision",
  "lock_legacy_ai_member",
];
const ROUTINE_OBJECTS = [
  "webhookEnabled",
  "githubEnabled",
  "messageProvider",
  "emailSenders",
  "eventFilters",
  "spaceEvents",
  "routine_compat_input",
  "routine_compat_output",
  "routine_previous_write",
  "routine_project_subscriptions",
  "routine_legacy_subscriptions",
];
const TASK_OBJECTS = [
  "tasks",
  "bridge_run_delete",
  "bridge_run_insert",
  "bridge_run_edit",
  "bridge_task_edit",
  "remove_run_task",
  "bridge_run_instructions",
  "mirror_run_instructions",
  "runs_taskId_key",
  "runs_taskId_fkey",
  "runs_taskId_idx",
  "task_callbacks_run_fkey",
];

const namesObject = (text, name) => new RegExp(`\\b${name}\\b`, "i").test(text);
const namesOne = (text, names) => names.some((name) => namesObject(text, name));
// The bare name, a schema prefix, and the quoted name. Not a longer identifier.
const PILOT_NEW_YES =
  /\bcreate\s+(or\s+replace\s+)?function\s+(?:(?:"[^"]+"|[A-Za-z_][\w]*)\s*\.\s*)?(?:"pilot_new_yes"|(?<![A-Za-z0-9_])pilot_new_yes)\s*\(/i;

/** The held names when every one is one of the six removals. */
export function keptWaiting(held) {
  if (!held?.length || held.some((name) => !KEPT_WAITING.includes(name))) return null;
  return [...held].sort();
}

/**
 * True when the callback rule and task retirement are not in the same place:
 * both running, both already applied, both waiting, or both absent.
 */
export function splitTaskPair({ runs = [], finished = [], waiting = [] }) {
  const place = (name) => {
    if (runs.includes(name)) return "run";
    if (finished.includes(name)) return "done";
    if (waiting.includes(name)) return "wait";
    return "absent";
  };
  return place(CALLBACK_RULE) !== place(RETIRE_TASKS);
}

/** Drop names in `waiting` that this SQL needs to have already run. */
export function dependsOnWaiting(sql, waiting) {
  const text = stripSqlComments(sql);
  const hits = [];
  const add = (name) => {
    if (waiting.includes(name)) hits.push(name);
  };
  if (namesOne(text, AI_OBJECTS)) add(AI_DROP);
  if (namesOne(text, ROUTINE_OBJECTS)) add(ROUTINE_DROP);
  if (namesOne(text, TASK_OBJECTS)) {
    add(CALLBACK_RULE);
    add(RETIRE_TASKS);
  }
  if (namesObject(text, "computer_allowance_grants")) add(GRANT_DROP);
  if ((namesObject(text, "pilot_logins") && namesObject(text, "proof")) || PILOT_NEW_YES.test(text))
    add(PROOF_DROP);
  return hits;
}

/** What the owner can still undo, once the trial has accepted this path. */
export function keptReturnLines(earlier, earlierPossible) {
  const second = !earlier
    ? "No earlier return is on record."
    : earlierPossible
      ? "The earlier return stays possible."
      : "The earlier return does not stay possible.";
  return [
    `The return to the version in use stays open. ${second}`,
    "--end-previous-return is not active. It stays a separate choice, only if the owner wants to run these removals. Restoring that version's backup drops everything written after the backup.",
  ];
}

/**
 * Why this deployed list cannot be used with this registry, or null.
 * Every name in the list must already be finished. Other finished names are
 * accepted only when the new image contains them and they are not one of the
 * six. After a return, a list that still contains those six, while newer
 * migrations are already finished, names what to leave out.
 */
export function registryListError(deployed, finished, { kept, imageNames }) {
  const deployedSet = new Set(deployed);
  const finishedSet = new Set(finished);
  const image = new Set(imageNames ?? []);
  const extra = finished.filter((name) => !deployedSet.has(name));
  const leaveOut = KEPT_WAITING.filter(
    (name) => deployedSet.has(name) && !finishedSet.has(name),
  ).sort();
  if (extra.length && leaveOut.length)
    return `The deployed list does not match the migration registry. Leave these names out: ${listed(leaveOut)}.`;
  if (!kept) return null;
  const mismatch = `The finished migrations do not match the deployed list. Finished: ${finished.length}. Deployed: ${deployed.length}.`;
  if (deployed.some((name) => !finishedSet.has(name))) return mismatch;
  const refused = extra.some((name) => KEPT_WAITING.includes(name) || !image.has(name));
  return refused ? mismatch : null;
}

/**
 * Reads the migration registry and prints names and counts. Stops when one of
 * the six was attempted, left unfinished or rolled back, when the callback
 * rule and task retirement are split, or when the list does not match the
 * registry. imageNames are the migrations inside the new image.
 */
export function requireRegistry(database, deployed, { runs, kept, imageNames }) {
  const quoted = KEPT_WAITING.map((name) => `'${name}'`).join(", ");
  const bad = query(
    database,
    `SELECT migration_name FROM public._prisma_migrations
     WHERE migration_name IN (${quoted})
     GROUP BY migration_name
     HAVING bool_or(finished_at IS NULL OR rolled_back_at IS NOT NULL)`,
  );
  if (bad.length)
    throw new Error(
      `These removals were attempted and did not finish: ${listed(bad)}. Ask for help.`,
    );
  const finished = applied(database);
  const waiting = waitingOn(database);
  if (splitTaskPair({ runs, finished, waiting }))
    throw new Error(
      `These two removals must wait together or run together: ${CALLBACK_RULE}, ${RETIRE_TASKS}.`,
    );
  const listError = registryListError(deployed, finished, { kept, imageNames });
  if (listError) throw new Error(listError);
  if (kept) {
    const deployedSet = new Set(deployed);
    const allowed = new Set([...KEPT_WAITING, ...LATER_WAITING]);
    const extra = waiting.filter((name) => !deployedSet.has(name) && !allowed.has(name));
    if (extra.length)
      throw new Error(`Migrations waiting are not the expected ones: ${listed(extra)}.`);
    const omitted = KEPT_WAITING.filter(
      (name) => !deployedSet.has(name) && !finished.includes(name),
    );
    const notWaiting = omitted.filter((name) => !waiting.includes(name));
    if (notWaiting.length)
      throw new Error(`These removals are not waiting and did not finish: ${listed(notWaiting)}.`);
  }
  console.log(`Migrations finished: ${finished.length}. Migrations waiting: ${waiting.length}.`);
  console.log(`Waiting: ${listed(waiting)}`);
}

/** After migrate, at open, and on a later start: held names stayed waiting. */
export function stillWaiting(database, held) {
  const kept = keptWaiting(held);
  if (!kept) return;
  const ran = kept.filter((name) => applied(database).includes(name));
  if (ran.length) throw new Error(`These were held and must not run: ${listed(ran)}.`);
  const waiting = waitingOn(database);
  const lost = kept.filter((name) => !waiting.includes(name));
  if (lost.length) throw new Error(`These were held and are no longer waiting: ${listed(lost)}.`);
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
  if (missing.length) throw new Error(`The migrations inside the image ${image} cannot be read.`);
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
