#!/usr/bin/env node
// Runs memory-labels.sql on an invented schema that has only what the script names. It proves the
// SQL, not the real memory service: that schema, its triggers and its rights are not public.
// Needs Docker and the local image postgres:18.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expectDocker } from "./cutover-lib.mjs";

expectDocker(process.env.EXPECT_DOCKER);
const name = `sf-memory-labels-${process.pid}`;
const script = readFileSync(new URL("memory-labels.sql", import.meta.url), "utf8");
const docker = (args, input) => {
  const result = spawnSync("docker", args, { encoding: "utf8", input });
  assert.equal(result.status, 0, `docker ${args[0]}\n${result.stderr}`);
  return result.stdout.trim();
};
const psql = (input, ...options) =>
  docker(["exec", "-i", name, "psql", "-XqAt", "-U", "postgres", ...options], input);

const tenant = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
// The previous spelling is read from the script, which names it once.
const old = /WHEN 'forward' THEN '(\w+)-'/.exec(script)[1];
// The seven families that the app writes, then two labels that must stay as they are.
const families = ["note", `note-scope:${old}`, `note-bot:${old}-7`, "team-learning"].concat([
  "entry",
  "rule",
  "sheet",
]);
const others = ["mine", `${old}-notebook`];
const labels = [...families.map((name) => `${old}-${name}`), ...others];
const renamed = [...families.map((name) => `secondfire-${name}`), ...others];
const array = (list) => `ARRAY[${list.map((label) => `'${label}'`).join(",")}]`;

const run = (direction, id = tenant, ...more) =>
  psql(script, "-v", `tenant=${id}`, "-v", `direction=${direction}`, ...more);
const apply = ["-v", "apply=on"];
/** Labels of both tenants, and which imports could still be undone. */
const state = () =>
  psql(`SELECT r.tenant_id, r.labels, g.change_generation = d.change_generation
    FROM memory.document_revisions r
    JOIN memory.documents d ON (d.tenant_id, d.id) = (r.tenant_id, r.document_id)
    LEFT JOIN memory.document_import_generations g ON (g.tenant_id, g.document_id) = (d.tenant_id, d.id)
    ORDER BY 1, r.document_id;`);
/** The totals before and after, without the word that changes. */
const totals = (output) => {
  const [before, after] = output.split(/^After$/m);
  const count = (text) =>
    [...text.matchAll(/\|(\d+)$/gm)].reduce((sum, [, number]) => sum + Number(number), 0);
  return [count(before), count(after)];
};

try {
  docker(["run", "-d", "--name", name, "-e", "POSTGRES_PASSWORD=invented", "postgres:18"]);
  for (let left = 60; ; left -= 1) {
    const args = ["exec", name, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"];
    if (spawnSync("docker", args).status === 0) break;
    assert.ok(left, "PostgreSQL did not start");
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  psql(`CREATE SCHEMA memory;
    CREATE TABLE memory.documents (tenant_id uuid, id int, change_generation int DEFAULT 1);
    CREATE TABLE memory.document_revisions (tenant_id uuid, document_id int, labels text[]);
    CREATE TABLE memory.document_import_generations
      (tenant_id uuid, import_key text, document_id int, change_generation int);
    INSERT INTO memory.documents (tenant_id, id) VALUES ('${tenant}', 1), ('${tenant}', 2), ('${other}', 3);
    INSERT INTO memory.document_revisions VALUES ('${tenant}', 1, ${array(labels)}),
      ('${tenant}', 2, ${array(labels)}), ('${other}', 3, ${array(labels)});
    INSERT INTO memory.document_import_generations VALUES
      ('${tenant}', 'can be undone', 1, 1), ('${tenant}', 'changed since', 2, 0);
    CREATE FUNCTION memory.changed() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      UPDATE memory.documents SET change_generation = change_generation + 1
      WHERE (tenant_id, id) = (NEW.tenant_id, NEW.document_id);
      RETURN NEW;
    END $$;
    CREATE TRIGGER changed AFTER UPDATE ON memory.document_revisions
      FOR EACH ROW EXECUTE FUNCTION memory.changed();`);
  const first = state();

  assert.deepEqual(totals(run("forward")), [14, 14]);
  assert.equal(state(), first, "A trial must change nothing");

  const wrong = "33333333-3333-4333-8333-333333333333";
  assert.deepEqual(totals(run("forward", wrong, ...apply)), [0, 0]);
  assert.equal(state(), first, "An unknown tenant must change nothing");

  assert.deepEqual(totals(run("forward", tenant, ...apply)), [14, 14]);
  assert.equal(
    state(),
    first
      .replaceAll(labels.join(","), renamed.join(","))
      .replace(`${other}|{${renamed.join(",")}}`, `${other}|{${labels.join(",")}}`),
    "Only the labels of this tenant change, and only one import can still be undone",
  );

  assert.deepEqual(totals(run("reverse", tenant, ...apply)), [14, 14]);
  assert.equal(state(), first, "The way back must restore every label");
  console.log("The memory labels go forward and back on the invented schema.");
} finally {
  spawnSync("docker", ["rm", "-f", "-v", name]);
}
