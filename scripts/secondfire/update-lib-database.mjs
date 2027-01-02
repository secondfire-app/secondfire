// Proves that the version in use can go on with the database of the new one, and copies it.
//
// The proof does not read the SQL of the migrations. It runs them on a trial copy of the database
// in use, and compares what the version in use needs with what is there afterwards.
import { spawnSync } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import { docker, duration, lines, listed, runDocker } from "./cutover-lib.mjs";
import { query } from "./cutover-lib-database.mjs";
import { pendingDrops, protectDrops } from "./update/update-lib-drops.mjs";

const TRIAL = "update_trial";
/** Written on the databases that these scripts make, so that they never drop another one. */
const OURS = "Made by an update of Secondfire. It can be removed.";
const quoted = (name) => `"${name.replaceAll('"', '""')}"`;
const inside = (database, name) => ({ ...database, name });

// Migrations

export const applied = (database) =>
  query(
    database,
    "SELECT migration_name FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL",
  ).sort();

/** Migrations that began and did not end. No version starts over one of them. */
export const unfinished = (database) =>
  query(
    database,
    "SELECT migration_name FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL",
  );

/**
 * Migrations that an earlier update held back on this database, and that nobody ever tried. One
 * that was marked as rolled back can have left a part of its changes, so it does not count as
 * waiting, and nothing goes on over it.
 */
export function waitingOn(database) {
  const [found] = query(database, "SELECT to_regclass('public._deferred_migrations') IS NOT NULL");
  if (found !== "t") return [];
  const namesWhere = (condition) =>
    query(
      database,
      `SELECT name FROM public._deferred_migrations d
       LEFT JOIN public._prisma_migrations m ON m.migration_name = d.name GROUP BY name HAVING ${condition}`,
    ).sort();
  const tried = namesWhere(
    "count(m.migration_name) > 0 AND NOT bool_or(m.finished_at IS NOT NULL AND m.rolled_back_at IS NULL)",
  );
  if (tried.length)
    throw new Error(
      `These migrations were held back, but somebody tried them and they did not finish: ${listed(tried)}. They can have changed a part of the database. Ask for help.`,
    );
  return namesWhere("count(m.migration_name) = 0");
}

/** The migrations of an image, and those that it holds back because they remove something. */
export function deferredOfImage(image) {
  const { status, stdout } = docker([
    ...["run", "--rm", "--pull", "never", "--network", "none", "--entrypoint", "sh", image, "-c"],
    `cd /app/packages/db/prisma/migrations && for f in */migration.sql; do
  case "$(head -n 1 "$f")" in "-- deferred"*) echo "\${f%/*}" ;; esac
done`,
  ]);
  if (status !== 0) throw new Error(`The migrations inside the image ${image} cannot be read.`);
  return lines(stdout);
}

/** What migrate of the new version does with each migration that is not applied yet. */
export function planMigrations({ done, inUse, next, deferred }) {
  const pending = next.filter((name) => !done.includes(name));
  const callbackRule = "20270320000002_secondfire_callback_rule";
  if (next.includes("20270322000001_secondfire_keep_return") && !next.includes(callbackRule))
    throw new Error(`The image is missing ${callbackRule}. Rebuild it before updating.`);
  // These releases can be skipped. A packaging mistake must not turn a delayed
  // deletion into an immediate one, even when the owner accepts a restore-only update.
  for (const name of [
    "20270313000000_drop_trial_model_picker",
    "20270316000000_drop_routine_items",
    "20270316000001_external_trigger_old_key_drop",
    "20270316010000_drop_legacy_boards",
    "20270319000001_drop_ai_data_legacy",
    "20270319010001_drop_routine_trigger_columns",
    callbackRule,
    "20270320000003_retire_tasks",
    "20270325000000_drop_computer_allowance_grants",
    "20270325000000_pilot_login_without_proof",
    "20270329000000_drop_billing_entry_service_kind",
  ]) {
    if (pending.includes(name) && !deferred.includes(name))
      throw new Error(
        `The image lost the deferred marker for ${name}. Rebuild it before updating.`,
      );
  }
  const waits = pending.filter((name) => deferred.includes(name) && !inUse.includes(name));
  return { runs: pending.filter((name) => !waits.includes(name)), waits };
}

// Shape

const SHAPE = `WITH known AS (
  SELECT c.oid, c.relkind, c.relispartition, n.nspname || '.' || c.relname AS name
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm') AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
    AND c.relname NOT IN ('_prisma_migrations', '_deferred_migrations')
), fields AS (
  SELECT k.name AS "table", k.relkind, a.* FROM known k JOIN pg_attribute a
    ON a.attrelid = k.oid AND a.attnum > 0 AND NOT a.attisdropped
)
SELECT json_build_array('table', name) FROM known WHERE relkind IN ('r', 'p') AND NOT relispartition
UNION ALL SELECT json_build_array('column', "table", attname, format_type(atttypid, atttypmod)) FROM fields
UNION ALL SELECT json_build_array('required', "table", attname) FROM fields
  WHERE relkind IN ('r', 'p') AND attnotnull AND NOT atthasdef AND attidentity = ''
UNION ALL SELECT json_build_array('empty', "table", attname) FROM fields
  WHERE relkind IN ('r', 'p') AND NOT attnotnull AND NOT atthasdef AND attidentity = ''
UNION ALL SELECT json_build_array('rule', k.name, pg_get_constraintdef(c.oid),
    (SELECT coalesce(json_agg(a.attname), '[]') FROM pg_attribute a
      WHERE a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)), c.contype,
    -- What the rule says of a row whose writer does not know any of its columns.
    CASE c.contype WHEN 'c' THEN 'SELECT coalesce((' || pg_get_expr(c.conbin, c.conrelid) || '), true) FROM (SELECT ' ||
      (SELECT string_agg('(' || coalesce(pg_get_expr(d.adbin, d.adrelid), 'NULL') || ')::' ||
          format_type(a.atttypid, a.atttypmod) || ' AS ' || quote_ident(a.attname), ', ')
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey) AND a.attidentity = '') || ') AS written' END)
  FROM known k JOIN pg_constraint c ON c.conrelid = k.oid WHERE c.contype <> 'n'
UNION ALL SELECT json_build_array('rule', k.name,
    'UNIQUE' || regexp_replace(pg_get_indexdef(i.indexrelid), '^.*? USING', ''),
    -- With the columns inside an expression or a condition, which are not in indkey.
    (SELECT coalesce(json_agg(DISTINCT a.attname), '[]') FROM pg_depend d JOIN pg_attribute a
      ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid AND a.attnum > 0
      WHERE d.classid = 'pg_class'::regclass AND d.objid = i.indexrelid AND d.refobjid = i.indrelid),
    CASE WHEN i.indexprs IS NULL THEN 'u' ELSE 'expression' END)
  FROM known k JOIN pg_index i ON i.indrelid = k.oid
  WHERE i.indisunique AND NOT EXISTS (SELECT FROM pg_constraint WHERE conindid = i.indexrelid)
UNION ALL SELECT json_build_array('value', t.typname, e.enumlabel) FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
UNION ALL SELECT json_build_array('function', n.nspname || '.' || p.proname || '(' ||
    pg_get_function_identity_arguments(p.oid) || ') ' || coalesce(pg_get_function_result(p.oid), ''))
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
    AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
UNION ALL SELECT json_build_array('right', k.name, r.rolname, p) FROM known k
  CROSS JOIN pg_roles r CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
  WHERE r.rolcanlogin AND NOT r.rolsuper AND has_table_privilege(r.oid, k.oid, p)`;

/** What a version can see of a database: tables, columns, values, rules, functions and rights. */
export function readShape(database) {
  const shape = {
    ...{ tables: [], columns: {}, required: [], empty: [], rules: [], names: [], queue: [] },
    rights: [],
  };
  for (const row of query(database, SHAPE)) {
    const [kind, first, second, third, type, trial] = JSON.parse(row);
    if (kind === "table") shape.tables.push(first);
    else if (kind === "column") shape.columns[`${first}.${second}`] = third;
    else if (kind === "required") shape.required.push(`${first}.${second}`);
    else if (kind === "empty") shape.empty.push(`${first}.${second}`);
    else if (kind === "rule")
      shape.rules.push({ table: first, text: second, columns: third, type, trial });
    else if (kind === "right")
      shape.rights.push({ table: first, text: `${second} may not ${third} in ${first} any more` });
    else shape.names.push(kind === "value" ? `value ${second} of ${first}` : `function ${first}`);
  }
  // The job queue has migrations of its own, and refuses a database that took a breaking one.
  if (shape.columns["graphile_worker.migrations.breaking"])
    shape.queue = query(database, "SELECT id FROM graphile_worker.migrations WHERE breaking");
  return shape;
}

/**
 * Whether a new rule can never refuse what a version writes that does not know its columns. They
 * then keep what they have in a row that exists, and get their default in a new one. When a rule
 * also reads a column that this version writes, or is of another kind, nobody can say.
 */
function isHarmless({ table, text, columns, type, trial }, needs, now, accepts) {
  const names = columns.map((column) => `${table}.${column}`);
  if (!names.length || names.some((name) => name in needs.columns)) return false;
  if (type === "c") return !text.includes("NOT VALID") && accepts(trial);
  // An empty value points to nothing, and is not the same as another empty one.
  return (
    ["f", "u"].includes(type) &&
    !text.includes("NULLS NOT DISTINCT") &&
    names.every((name) => now.empty.includes(name))
  );
}

/**
 * Rules read by hand, because the comparison cannot tell a wider one from a stricter one. Each
 * counts only in place of the narrower one.
 */
const WIDER_RULES = new Map([
  // v0.48.0: a live call with a price of zero records its usage too.
  [
    `public.speech_costs CHECK ((("reservedMicros" > 0) OR (("reservedMicros" = 0) AND (operation = 'live'::text) AND (unit = 'seconds'::text) AND ("microsPerUnit" = (0)::double precision))))`,
    'public.speech_costs CHECK (("reservedMicros" > 0))',
  ],
]);

/**
 * Why a version that needs one shape cannot work with another one. Empty when it can. `accepts`
 * tells whether a CHECK lets the defaults of its columns through.
 */
export function losses(needs, now, accepts = () => false) {
  const tablesOf = ({ columns }) =>
    new Set(Object.keys(columns).map((name) => name.replace(/\.[^.]*$/, "")));
  const [hasTable, left] = [tablesOf(needs), tablesOf(now)];
  const rules = new Set(needs.rules.map(({ table, text }) => `${table} ${text}`));
  const gone = (before, after) => before.filter((name) => !after.includes(name));
  return [
    ...Object.entries(needs.columns).flatMap(([name, type]) => {
      if (!(name in now.columns)) return [`${name} is gone`];
      return now.columns[name] === type
        ? []
        : [`${name} changed from ${type} to ${now.columns[name]}`];
    }),
    ...gone(needs.names, now.names).map((name) => `${name} is gone`),
    ...gone(now.required, needs.required)
      .filter((name) => name in needs.columns || hasTable.has(name.replace(/\.[^.]*$/, "")))
      .map((name) => `${name} is now required`),
    ...now.rules
      .filter(
        (rule) =>
          hasTable.has(rule.table) &&
          !rules.has(`${rule.table} ${rule.text}`) &&
          !rules.has(WIDER_RULES.get(`${rule.table} ${rule.text}`)) &&
          !isHarmless(rule, needs, now, accepts),
      )
      .map(
        ({ table, text }) =>
          `${table} has a new rule, which can refuse what the version in use writes: ${text}`,
      ),
    ...needs.rights
      .filter(
        ({ table, text }) => left.has(table) && !now.rights.some((right) => right.text === text),
      )
      .map(({ text }) => text),
    ...gone(now.queue, needs.queue).map((id) => `the job queue took its breaking migration ${id}`),
  ];
}

/** The answer of a CHECK. One that cannot be asked counts as no. */
const accepts = (database) => (trial) => {
  try {
    return query(database, `BEGIN READ ONLY;\n${trial};\nROLLBACK;`)[0] === "t";
  } catch {
    return false;
  }
};

/** Why the version that needs this shape cannot start on a database. Empty when it can. */
export const judge = (database, needs) => [
  ...unfinished(database).map((name) => `the migration ${name} did not finish`),
  ...losses(needs, readShape(database), accepts(database)),
];

/** Count and digest of the rows of every table, over the columns of a shape that are still there. */
function contentsOf(database, needs, now = needs) {
  const queries = needs.tables.flatMap((table) => {
    const own = Object.keys(needs.columns)
      .filter((name) => name.startsWith(`${table}.`) && !name.slice(table.length + 1).includes("."))
      .sort();
    // A table that lost something is already among the losses.
    if (!own.length || own.some((name) => now.columns[name] !== needs.columns[name])) return [];
    const [schema, name] = [
      table.slice(0, table.indexOf(".")),
      table.slice(table.indexOf(".") + 1),
    ];
    const row = own.map((column) => quoted(column.slice(table.length + 1))).join(", ");
    return `SELECT '${table.replaceAll("'", "''")}', count(*) || ' ' ||
      coalesce(sum(hashtextextended(ROW(${row})::text, 0)), 0) FROM ${quoted(schema)}.${quoted(name)}`;
  });
  return Object.fromEntries(
    query(database, `${queries.join("\nUNION ALL ")};`).map((line) => line.split("|")),
  );
}

// Databases that these scripts make

function make(database, name) {
  const admin = inside(database, "postgres");
  const [found] = query(
    admin,
    `SELECT coalesce(shobj_description(oid, 'pg_database'), '') = '${OURS}' FROM pg_database WHERE datname = '${name}'`,
  );
  if (found === "f")
    throw new Error(`A database "${name}" exists already, and is not of an update.`);
  query(
    admin,
    `${found ? `DROP DATABASE ${quoted(name)} WITH (FORCE);\n` : ""}CREATE DATABASE ${quoted(name)} TEMPLATE template0;
     COMMENT ON DATABASE ${quoted(name)} IS '${OURS}';`,
  );
  return inside(database, name);
}

const drop = (database, name) =>
  query(inside(database, "postgres"), `DROP DATABASE ${quoted(name)} WITH (FORCE);`);

/** A value as the container gets it: Compose writes each "$" of its resolved files twice. */
export const plain = (text) => String(text ?? "").replaceAll("$$", () => "$");

/** Runs migrate of a version on another database than its own, without touching its project. */
function migrateTrial(stack, database, list) {
  const { image, working_dir: folder, entrypoint, command, environment } = stack.services.migrate;
  const env = Object.fromEntries(
    Object.entries({ ...environment, RAKAZO_DEPLOYED_MIGRATIONS: list.join(",") }).map(
      ([key, text]) => [key, plain(text)],
    ),
  );
  for (const key of ["DATABASE_URL", "DATABASE_MIGRATION_URL"]) {
    const url = new URL(env[key]);
    url.pathname = `/${database.name}`;
    env[key] = url.href;
  }
  const networks = JSON.parse(
    runDocker(["inspect", "-f", "{{json .NetworkSettings.Networks}}", database.postgres]),
  );
  const [first, ...rest] = entrypoint ?? [];
  const result = spawnSync(
    "docker",
    [
      ...["run", "--rm", "--pull", "never", "--cpus", "1", "--network", Object.keys(networks)[0]],
      ...(folder ? ["--workdir", folder] : []),
      ...(first ? ["--entrypoint", first] : []),
      ...Object.keys(env).flatMap((key) => ["-e", key]),
      ...[image, ...rest, ...(command ?? []).map(plain)],
    ],
    { encoding: "utf8", env: { ...process.env, ...env } },
  );
  if (result.status !== 0)
    throw new Error(
      `migrate of "${image}" failed on a copy of your database: ${lastLines(result)}`,
    );
}

export function lastLines({ stdout, stderr }) {
  const output = lines(`${stdout}\n${stderr}`);
  const recovery = output.find((line) =>
    line.includes("ERROR: Legacy boards have uncopied or changed tickets:"),
  );
  return `\n${recovery ?? output.slice(-15).join("\n")}`;
}

/**
 * Runs the migrations of the new version on a copy of the database in use, while people work, and
 * says what the version in use would lose. The copy is removed.
 */
export function tryMigrations({ database, stacks, known, plan, earlierNeeds }) {
  const seconds = {};
  const measure = (name, work) => {
    const started = Date.now();
    const result = work();
    seconds[name] = (Date.now() - started) / 1000;
    return result;
  };
  const trial = make(database, TRIAL);
  try {
    measure("copy", () => {
      const { status, stderr } = docker([
        ...["exec", database.postgres, "nice", "-n", "19", "bash", "-o", "pipefail", "-c"],
        'pg_dump -U "$1" -d "$2" -Fc -Z 0 | pg_restore -U "$1" -d "$3" --exit-on-error',
        ...["copy", database.owner, database.name, TRIAL],
      ]);
      if (status !== 0) throw new Error(`The database cannot be copied: ${stderr.trim()}`);
    });
    const missing = (names) => {
      const done = applied(trial);
      return names.filter((name) => !done.includes(name));
    };
    // migrate holds back a migration that removes something the first time it sees it, whatever
    // the list says. The second time counts, and every start of the site is one: so it runs twice
    // also when the first time did everything, or had nothing to do.
    const twice = (stack, names) => {
      for (let i = 0; i < 2; i += 1) migrateTrial(stack, trial, known);
      if (missing(names).length)
        throw new Error(`migrate did not apply ${listed(missing(names))}. Ask for help.`);
    };
    // What the version in use needs is what its own migrations leave, also those that still wait.
    const own = plan.runs.filter((name) => known.includes(name));
    const checkedDrops = pendingDrops(known, applied(trial));
    protectDrops(trial, checkedDrops);
    if (own.length) twice(stacks.inUse, own);
    const needs = readShape(trial);
    const before = contentsOf(trial, needs);
    measure("migrate", () => twice(stacks.next, plan.runs));
    const early = plan.waits.filter((name) => !missing([name]).length);
    if (early.length) throw new Error(`migrate did not hold back ${listed(early)}. Ask for help.`);
    const now = readShape(trial);
    const after = contentsOf(trial, needs, now);
    const accepted = accepts(trial);
    return {
      needs,
      checkedDrops,
      reasons: losses(needs, now, accepted),
      earlierReasons: earlierNeeds ? losses(earlierNeeds, now, accepted) : null,
      changes: Object.keys(after).filter((table) => after[table] !== before[table]),
      seconds,
    };
  } finally {
    drop(database, TRIAL);
  }
}

// Backup

/** Writes a new file that only its owner can read, with what a command inside PostgreSQL says. */
function save({ postgres }, file, command) {
  const out = openSync(file, "wx", 0o600);
  try {
    const { status, stderr } = spawnSync("docker", ["exec", postgres, ...command], {
      encoding: "utf8",
      stdio: ["ignore", out, "pipe"],
    });
    if (status !== 0) throw new Error(`${command[0]} failed: ${stderr?.trim()}`);
  } finally {
    closeSync(out);
  }
}

export function saveDatabase(database, folder) {
  const { owner, name } = database;
  save(database, `${folder}/roles.sql`, ["pg_dumpall", "-U", owner, "--globals-only"]);
  const file = `${folder}/database.dump`;
  save(database, file, ["pg_dump", "-U", owner, "-d", name, "-Fc", "--compress=zstd:1"]);
  return file;
}

/**
 * Puts the backup in the place of a database, which gets another name. Both names change in one
 * step, so an interruption leaves either the one or the other, never none.
 */
export function restoreBackup(database, file) {
  const copy = make(database, `${database.name}_restore`);
  const input = openSync(file, "r");
  try {
    const args = ["exec", "-i", database.postgres, "pg_restore", "-U", database.owner];
    const { status, stderr } = spawnSync("docker", [...args, "-d", copy.name, "--exit-on-error"], {
      encoding: "utf8",
      stdio: [input, "ignore", "pipe"],
    });
    if (status !== 0) throw new Error(`The backup cannot be restored: ${stderr.trim()}`);
  } finally {
    closeSync(input);
  }
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const aside = `${database.name}_aside_${stamp}`;
  const [old, restored] = [quoted(database.name), quoted(copy.name)];
  query(
    inside(database, "postgres"),
    `SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity WHERE datname IN ('${database.name}', '${copy.name}');
     BEGIN;
     ALTER DATABASE ${old} RENAME TO ${quoted(aside)};
     ALTER DATABASE ${restored} RENAME TO ${old};
     COMMENT ON DATABASE ${old} IS NULL;
     COMMIT;`,
  );
  return aside;
}

/** How long the database work takes with the site closed, from what the trial took. */
export const describeTimes = ({ copy, migrate }) =>
  `On the copy: ${duration(copy)} to copy the database, ${duration(migrate)} to migrate it.`;
