import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { readBlocks } from "../secondfire/rehearsal/guide.mjs";
import { GRANT_DROP, PROOF_DROP } from "../secondfire/update/update-lib-drops.mjs";
import {
  CALLBACK_RULE,
  dependsOnWaiting,
  KEPT_WAITING,
  keptWaiting,
  RETIRE_TASKS,
  registryListError,
  splitTaskPair,
} from "../secondfire/update/update-lib-kept.mjs";
import { judgeFilesTouched, parseUpdate, settingChangeLines } from "../secondfire/update-lib.mjs";
import { lastLines, losses, planMigrations } from "../secondfire/update-lib-database.mjs";
import { inventedInstall, root, writeCheckout } from "./secondfire-guide-shell.mjs";

const blocks = readBlocks("docs/secondfire/update-and-return.md");

test("the board recovery instruction survives a long migration runner stack trace", () => {
  const reason =
    "ERROR: Legacy boards have uncopied or changed tickets: one, two. Restart the worker.";
  const stack = "    at migrate()\n".repeat(25);
  for (const stream of ["stdout", "stderr"]) {
    const output = lastLines({
      stdout: "",
      stderr: "",
      [stream]: `migrate-1 | ${reason}\n${stack}`,
    });
    assert.ok(output.includes(reason));
  }
});

test("no page starts the migrations of an install that exists without the list", () => {
  const page = readFileSync(`${root}docs/secondfire/CUTOVER.md`, "utf8");
  for (const section of page.split(/^## /m)) {
    // A new install has no earlier version to go back to.
    if (section.startsWith("Install\n")) continue;
    if (/\bup\b[^\n`]*\b(migrate|api|worker)\b/.test(section) || section.startsWith("Update"))
      assert.match(section, /RAKAZO_DEPLOYED_MIGRATIONS/, section.split("\n")[0]);
  }
});

test("the guide writes the list once, and passes every file of both versions", () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "update-guide-")));
  try {
    const { bin, old, env } = inventedInstall(dir);
    const next = writeCheckout(path.join(dir, "new"));
    symlinkSync(`${root}scripts`, path.join(next, "scripts"));
    const nextEnv = path.join(dir, "next.env");
    writeFileSync(nextEnv, "KEPT=yes\nRAKAZO_DEPLOYED_MIGRATIONS=of_another_update", {
      mode: 0o600,
    });
    // A folder whose name begins like the checkout must not move with it.
    const host = `${old}-host`;
    const values = {
      ...{ DOCKER_NAME: "invented", NEW: next, OLD: old, HOST: host, NEW_ENV: nextEnv },
      ...{ OLD_ENV: env, BACKUPS: dir, PATH: `${bin}:${process.env.PATH}`, HOME: dir },
    };
    const script = `set -e\n${blocks.get("shell")}\n${blocks.get("list")}\n${blocks.get("list")}
printf 'FILE %s\\n' "\${UPDATE[@]}"`;
    const { status, stdout, stderr } = spawnSync("bash", ["-c", script], {
      ...{ encoding: "utf8", env: values },
    });
    assert.equal(status, 0, stderr);
    assert.equal(
      readFileSync(nextEnv, "utf8").replaceAll(/\n+/g, "\n"),
      "KEPT=yes\nRAKAZO_DEPLOYED_MIGRATIONS=0001_first,20260102000000_two,20260103000000_shared\n",
    );
    assert.equal(statSync(nextEnv).mode & 0o077, 0);
    // Only what waits in the database leaves the list, at any place in it.
    const psql = path.join(bin, "docker");
    const fake = readFileSync(psql, "utf8");
    const holding = (names) => {
      writeFileSync(
        psql,
        fake.replace('case "$*" in', `case "$*" in\n  exec*) echo "${names}" ;;`),
      );
      return spawnSync("bash", ["-c", `${script}\n${blocks.get("hold")}`], {
        ...{ encoding: "utf8", env: values },
      }).status;
    };
    for (const [names, left] of [
      ["0001_first 20260103000000_shared", "20260102000000_two"],
      ["20260102000000_two", "0001_first,20260103000000_shared"],
    ]) {
      assert.equal(holding(names), 0);
      assert.match(readFileSync(nextEnv, "utf8"), new RegExp(`DEPLOYED_MIGRATIONS=${left}\n$`));
    }
    assert.equal(holding(""), 1);
    writeFileSync(psql, fake);
    assert.equal(spawnSync("bash", ["-c", script], { env: values }).status, 0);
    // A person's shell goes on after an error, and must not spoil the file.
    const kept = readFileSync(nextEnv, "utf8");
    const byHand = `${blocks.get("shell")}\nOLD=${dir}/nothing\n${blocks.get("list")}`;
    const failed = spawnSync("bash", ["-c", byHand], { encoding: "utf8", env: values });
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /was not changed/);
    assert.equal(readFileSync(nextEnv, "utf8"), kept);
    // The shell of the guide moves to another folder, so it makes every path full first.
    const near = { ...values, NEW: "new", BACKUPS: "copies" };
    const moved = spawnSync("bash", ["-c", `${blocks.get("shell")}\necho "$NEW $BACKUPS"`], {
      ...{ encoding: "utf8", env: near, cwd: dir },
    });
    assert.match(moved.stdout, new RegExp(`^${next} ${path.join(dir, "copies")}$`, "m"));
    const files = stdout.split("\n").filter((line) => line.startsWith("FILE /"));
    const [before, after] = [old, next].map((folder) =>
      files
        .filter((line) => line.startsWith(`FILE ${folder}/`))
        .map((line) => line.split(folder)[1]),
    );
    assert.ok(before.length > 5);
    assert.deepEqual(after, before);
    assert.equal(files.filter((line) => line.startsWith(`FILE ${host}/`)).length, 6);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("each version keeps its own files, and an option of the wrong script is refused", () => {
  const args = [
    ...["--expect-docker", "host", "--in-use", "--env-file", "old", "-f", "a", "-f", "b"],
    ...["--next", "--env-file", "new", "-f", "c", "--apply"],
  ];
  const opts = parseUpdate(args, { apply: false });
  assert.deepEqual([opts.inUse.envFile, opts.inUse.composeFiles], ["old", ["a", "b"]]);
  assert.deepEqual([opts.next.envFile, opts.next.composeFiles], ["new", ["c"]]);
  assert.equal(opts.apply, true);
  assert.throws(() => parseUpdate([...args, "--from-backup"], { apply: false }), /Unknown option/);
  assert.throws(() => parseUpdate(["-f", "a", ...args], { apply: false }), /--in-use or --next/);
  assert.throws(() => parseUpdate(args.slice(0, 9), { apply: false }), /After --next/);
});

test("a migration that removes something waits until the version in use has it too", () => {
  const plan = (inUse) =>
    planMigrations({ done: ["1"], inUse, next: ["1", "2-drop", "3"], deferred: ["2-drop"] });
  assert.deepEqual(plan(["1"]), { runs: ["3"], waits: ["2-drop"] });
  assert.deepEqual(plan(["1", "2-drop"]), { runs: ["2-drop", "3"], waits: [] });
});

test("stops a direct update when the image lost a deferred drop marker", () => {
  for (const name of [
    "20270316010000_drop_legacy_boards",
    "20270319000001_drop_ai_data_legacy",
    "20270319010001_drop_routine_trigger_columns",
    "20270320000002_secondfire_callback_rule",
    "20270320000003_retire_tasks",
    "20270325000000_drop_computer_allowance_grants",
    "20270325000000_pilot_login_without_proof",
    "20270329000000_drop_billing_entry_service_kind",
  ]) {
    const update = { done: ["base"], inUse: ["base"], next: ["base", name] };
    assert.throws(() => planMigrations({ ...update, deferred: [] }), new RegExp(name));
    assert.deepEqual(planMigrations({ ...update, deferred: [name] }), { runs: [], waits: [name] });
  }
});

test("an image cannot omit the callback rule before retiring tasks", () => {
  const retire = "20270320000003_retire_tasks";
  const keep = "20270322000001_secondfire_keep_return";
  assert.throws(
    () => planMigrations({ done: [], inUse: [], next: [retire, keep], deferred: [retire] }),
    /secondfire_callback_rule/,
  );
});

test("only what the version in use needs closes the way back", () => {
  const shape = (more) => ({
    ...{ columns: { "public.notes.id": "integer", "public.notes.name": "text" }, names: [] },
    ...{ required: ["public.notes.id"], rules: [], queue: [], tables: [], empty: [], rights: [] },
    ...more,
  });
  const rule = (columns, more) => ({
    columns: { ...shape().columns, "public.notes.size": "integer", "public.notes.kind": "text" },
    empty: ["public.notes.size"],
    rules: [{ table: "public.notes", text: "UNIQUE (x)", type: "u", columns, ...more }],
  });
  const { columns } = shape();
  const reasons = (more, accepts) => losses(shape(), shape(more), accepts);
  // New tables, new columns with a default and rules on them do not concern it.
  assert.deepEqual(reasons({ columns: { ...columns, "public.notes.size": "integer" } }), []);
  assert.deepEqual(reasons({ required: ["public.notes.id", "public.other.id"] }), []);
  assert.deepEqual(reasons(rule(["size"])), []);
  assert.match(reasons({ columns: { "public.notes.id": "integer" } })[0], /name is gone/);
  // No function is known as unused: an older writer can depend on what its trigger fills in.
  const names = ["function public.billing_entry_service_kind() trigger"];
  assert.match(losses(shape({ names }), shape())[0], /billing_entry_service_kind.* is gone/);
  assert.match(reasons({ required: ["public.notes.id", "public.notes.size"] })[0], /now required/);
  const refused = [
    ...[rule(["name"]), rule(["name", "size"]), rule(["size", "kind"]), rule([])],
    ...[rule(["size"], { type: "expression" }), rule(["name", "size"], { type: "c" })],
    rule(["size"], { text: "UNIQUE NULLS NOT DISTINCT (size)" }),
    rule(["size"], { type: "c", text: "CHECK (size > 0) NOT VALID" }),
  ];
  for (const more of refused) assert.match(reasons(more, () => true)[0], /new rule/);
  // A CHECK on new columns only: their defaults say whether an unaware writer passes it.
  assert.deepEqual(
    reasons(rule(["kind"], { type: "c", trial: "asked" }), (trial) => trial === "asked"),
    [],
  );
  assert.match(reasons(rule(["size"], { type: "c" }), () => false)[0], /new rule/);
  assert.deepEqual(reasons(rule(["size"], { type: "f" })), []);
  const rights = [{ table: "public.notes", text: "the app may not INSERT" }];
  assert.deepEqual(losses(shape({ rights }), shape()), ["the app may not INSERT"]);
  assert.deepEqual(losses(shape({ rights }), shape({ rights })), []);
  assert.match(reasons({ queue: ["20"] })[0], /job queue/);
});

test("the wider price rule for live calls leaves the way back open only in place of the old one", () => {
  const speech = (text) => ({
    ...{ columns: { "public.speech_costs.reservedMicros": "bigint" }, names: [], rights: [] },
    ...{ required: [], queue: [], tables: [], empty: [] },
    rules: text
      ? [{ table: "public.speech_costs", text, columns: ["reservedMicros"], type: "c" }]
      : [],
  });
  const wider = `CHECK ((("reservedMicros" > 0) OR (("reservedMicros" = 0) AND (operation = 'live'::text) AND (unit = 'seconds'::text) AND ("microsPerUnit" = (0)::double precision))))`;
  const narrow = speech('CHECK (("reservedMicros" > 0))');
  assert.deepEqual(losses(narrow, speech(wider)), []);
  assert.match(losses(speech(), speech(wider))[0], /new rule/);
  assert.match(losses(narrow, speech('CHECK (("reservedMicros" > 1))'))[0], /new rule/);
});

test("a folder that changed is told only when nothing in it explains why", () => {
  const found = [
    ...["changed\tdirectory\t.", "changed\tregular file\t./replaced", "filled\t\t./pages"],
    ...["changed\tdirectory\t./pages", "changed\tdirectory\t./owner", "gone\t\t./old/f"],
    "changed\tdirectory\t./old",
    // The api removes these at every start, whatever the version.
    ...["gone\t\t./staging/x", "gone\t\t./homes/.bot.staging-1/f", "changed\tdirectory\t./homes"],
    ...["gone\t\t./homes/.recovery-1", "changed\tdirectory\t./staging"],
  ];
  assert.deepEqual(judgeFilesTouched(found), ["./replaced", "./owner", "./old/f (gone)"]);
});

test("the 0.50 list removes only the two March 25 names", () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "update-march25-")));
  const env = path.join(dir, "new.env");
  const write = (list) => {
    writeFileSync(env, `KEPT=yes\nRAKAZO_DEPLOYED_MIGRATIONS=${list}\n`, { mode: 0o600 });
    return spawnSync(
      "bash",
      [
        "-c",
        `set -euo pipefail\nmigrations="$1"\nNEW_ENV="$2"\n${blocks.get("march25")}`,
        "bash",
        list,
        env,
      ],
      { encoding: "utf8" },
    );
  };
  try {
    const both = ["0001_first", GRANT_DROP, "20270326000000_pilot_key_change", PROOF_DROP].join(
      ",",
    );
    const ok = write(both);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(
      readFileSync(env, "utf8").replaceAll(/\n+/g, "\n"),
      "KEPT=yes\nRAKAZO_DEPLOYED_MIGRATIONS=0001_first,20270326000000_pilot_key_change\n",
    );
    const kept = readFileSync(env, "utf8");
    const missing = spawnSync(
      "bash",
      [
        "-c",
        `set -euo pipefail\nmigrations="$1"\nNEW_ENV="$2"\n${blocks.get("march25")}`,
        "bash",
        "0001_first",
        env,
      ],
      { encoding: "utf8" },
    );
    assert.equal(missing.status, 1, missing.stderr);
    assert.match(missing.stderr, /was not changed/);
    assert.equal(readFileSync(env, "utf8"), kept);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the 0.50 list can remove all six waiting names", () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "update-six-")));
  const env = path.join(dir, "new.env");
  const names = [
    "20270319000001_drop_ai_data_legacy",
    "20270319010001_drop_routine_trigger_columns",
    "20270320000002_secondfire_callback_rule",
    "20270320000003_retire_tasks",
    GRANT_DROP,
    PROOF_DROP,
  ];
  const list = ["0001_first", ...names, "20270326000000_pilot_key_change"].join(",");
  const run = (migrations) =>
    spawnSync(
      "bash",
      [
        "-c",
        `set -euo pipefail\nmigrations="$1"\nNEW_ENV="$2"\n${blocks.get("six")}`,
        "bash",
        migrations,
        env,
      ],
      { encoding: "utf8" },
    );
  try {
    writeFileSync(env, `KEPT=yes\nRAKAZO_DEPLOYED_MIGRATIONS=${list}\n`, { mode: 0o600 });
    const ok = run(list);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(
      readFileSync(env, "utf8").replaceAll(/\n+/g, "\n"),
      "KEPT=yes\nRAKAZO_DEPLOYED_MIGRATIONS=0001_first,20270326000000_pilot_key_change\n",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the six recorded removals may stay waiting while other migrations run", () => {
  const third = "20260202000000_drop_old_choice";
  assert.deepEqual(keptWaiting([...KEPT_WAITING].reverse()), [...KEPT_WAITING].sort());
  assert.deepEqual(keptWaiting([GRANT_DROP]), [GRANT_DROP]);
  assert.deepEqual(keptWaiting([PROOF_DROP, GRANT_DROP]), [GRANT_DROP, PROOF_DROP]);
  assert.equal(keptWaiting([]), null);
  assert.equal(keptWaiting([...KEPT_WAITING, third]), null);
  assert.equal(keptWaiting([third]), null);
  const waiting = [...KEPT_WAITING];
  assert.deepEqual(dependsOnWaiting("-- computer_allowance_grants\nSELECT 1;", waiting), []);
  assert.deepEqual(dependsOnWaiting("/* pilot_logins.proof */\nSELECT 1;", waiting), []);
  assert.deepEqual(dependsOnWaiting("SELECT 'computer_allowance_grants'", [GRANT_DROP]), [
    GRANT_DROP,
  ]);
  assert.deepEqual(
    dependsOnWaiting(
      "SELECT '-- still sql' FROM computer_allowance_grants WHERE id = 'x'",
      waiting,
    ),
    [GRANT_DROP],
  );
  assert.deepEqual(dependsOnWaiting("ALTER TABLE pilot_logins DROP COLUMN proof;", waiting), [
    PROOF_DROP,
  ]);
  assert.deepEqual(dependsOnWaiting("ALTER TABLE pilot_logins ADD note text;", waiting), []);
  assert.deepEqual(dependsOnWaiting("SELECT proof FROM other_table;", waiting), []);
  assert.deepEqual(dependsOnWaiting("ALTER TABLE runs ADD COLUMN note text;", waiting), []);
  assert.deepEqual(
    dependsOnWaiting(
      "CREATE TRIGGER keep BEFORE DELETE ON routines FOR EACH ROW EXECUTE FUNCTION keep();",
      waiting,
    ),
    [],
  );
  assert.deepEqual(dependsOnWaiting("$fn$ computer_allowance_grants $fn$", [GRANT_DROP]), [
    GRANT_DROP,
  ]);
  assert.deepEqual(
    dependsOnWaiting(
      "CREATE OR REPLACE FUNCTION pilot_new_yes() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;",
      [PROOF_DROP],
    ),
    [PROOF_DROP],
  );
  assert.deepEqual(
    dependsOnWaiting(
      "CREATE OR REPLACE FUNCTION public.pilot_new_yes() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;",
      [PROOF_DROP],
    ),
    [PROOF_DROP],
  );
  assert.deepEqual(
    dependsOnWaiting(
      'CREATE OR REPLACE FUNCTION "pilot_new_yes"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;',
      [PROOF_DROP],
    ),
    [PROOF_DROP],
  );
  assert.deepEqual(
    dependsOnWaiting(
      "CREATE OR REPLACE FUNCTION not_pilot_new_yes() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;",
      [PROOF_DROP],
    ),
    [],
  );
  assert.deepEqual(dependsOnWaiting("DROP TABLE tasks;", [RETIRE_TASKS]), [RETIRE_TASKS]);
  assert.deepEqual(dependsOnWaiting("DROP TRIGGER bridge_run_insert ON runs;", [CALLBACK_RULE]), [
    CALLBACK_RULE,
  ]);
  assert.equal(
    splitTaskPair({ runs: [], finished: [], waiting: [CALLBACK_RULE, RETIRE_TASKS] }),
    false,
  );
  assert.equal(
    splitTaskPair({ runs: [CALLBACK_RULE, RETIRE_TASKS], finished: [], waiting: [] }),
    false,
  );
  assert.equal(splitTaskPair({ runs: [], finished: waiting, waiting: [] }), false);
  assert.equal(
    splitTaskPair({ runs: [CALLBACK_RULE], finished: [], waiting: [RETIRE_TASKS] }),
    true,
  );
  assert.equal(
    splitTaskPair({ runs: [], finished: [CALLBACK_RULE], waiting: [RETIRE_TASKS] }),
    true,
  );
  const old = ["0001_finished"];
  const ran = "20270328000000_zero_price_live_speech";
  assert.equal(registryListError(old, old, { kept: [...KEPT_WAITING], imageNames: old }), null);
  assert.equal(
    registryListError([...old, ran], [...old, ran], {
      kept: [...KEPT_WAITING],
      imageNames: [...old, ran],
    }),
    null,
  );
  const afterReturn = registryListError(old, [...old, ran], {
    kept: [...KEPT_WAITING],
    imageNames: [...old, ran],
  });
  assert.equal(afterReturn, null);
  assert.match(
    registryListError(old, [...old, "not_in_the_image"], {
      kept: [...KEPT_WAITING],
      imageNames: old,
    }),
    /do not match the deployed list/,
  );
  assert.match(
    registryListError(old, [...old, KEPT_WAITING[0]], {
      kept: KEPT_WAITING.slice(1),
      imageNames: [...old, KEPT_WAITING[0]],
    }),
    /do not match the deployed list/,
  );
  const fullAfter = registryListError([...old, ...KEPT_WAITING], [...old, ran], {
    kept: null,
    imageNames: [...old, ran, ...KEPT_WAITING],
  });
  assert.match(fullAfter, /does not match the migration registry/);
  assert.match(fullAfter, /Leave these names out/);
  assert.doesNotMatch(fullAfter, /--end-previous-return/);
  for (const name of KEPT_WAITING) assert.match(fullAfter, new RegExp(name));
  assert.equal(
    registryListError([...old, ...KEPT_WAITING], old, { kept: null, imageNames: old }),
    null,
  );
  const saved = ["next\tapi\tENCRYPTION_KEY\taaa", "inUse\tapi\tENCRYPTION_KEY\tccc"];
  const changedNext = settingChangeLines(saved, [
    "next\tapi\tENCRYPTION_KEY\tbbb",
    "inUse\tapi\tENCRYPTION_KEY\tccc",
  ]);
  assert.match(changedNext[0], /Warning: ENCRYPTION_KEY changed on the new version\./);
  assert.match(changedNext[0], /It is an encryption key\./);
  assert.doesNotMatch(changedNext[0], /bbb/);
  const changedOld = settingChangeLines(saved, [
    "next\tapi\tENCRYPTION_KEY\taaa",
    "inUse\tapi\tENCRYPTION_KEY\tddd",
  ]);
  assert.match(changedOld[0], /Warning: ENCRYPTION_KEY changed on the version in use\./);
  assert.doesNotMatch(changedOld[0], /ddd/);
  const other = settingChangeLines(
    ["next\tapi\tPOSTGRES_PASSWORD\taaa"],
    ["next\tapi\tPOSTGRES_PASSWORD\tbbb"],
  );
  assert.match(other[0], /Warning: POSTGRES_PASSWORD changed on the new version\./);
  assert.doesNotMatch(other[0], /encryption key/i);
  assert.doesNotMatch(other[0], /bbb/);
  assert.deepEqual(settingChangeLines(undefined, saved), [
    "Warning: a setting changed after the update. The first return uses the images and continues.",
  ]);
  const audience = readFileSync(
    "packages/secondfire/migrations/20270330010000_secondfire_result_audience/migration.sql",
    "utf8",
  );
  assert.deepEqual(dependsOnWaiting(audience, waiting), []);
});
