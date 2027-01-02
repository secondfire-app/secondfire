import assert from "node:assert/strict";
import { chmodSync } from "node:fs";
import { parseUpdate, readUpdate } from "../update-lib.mjs";
import { apply, database, dir, file, step } from "./small-install.mjs";
import {
  between,
  databases,
  envFile,
  mustBe,
  project,
  sql,
  startUpdate,
  update,
  VERSIONS,
} from "./small-update.mjs";

const kinds = "20270402000000_credit_kinds";
const refused = /Restricted credits are still spendable/;
const spendable = (name = database) =>
  sql(
    `SELECT count(*) FROM model_credit_lots WHERE id = 'invented-lot' AND "availableMicros" > 0`,
    name,
  );

/** An already-running writer finishes after the front door stopped. */
function returnWithLateCredit(args) {
  file(
    "late-credit.sql",
    `INSERT INTO organization (id, name, slug, "createdAt")
     VALUES ('demo', 'Demo', 'demo', now());
     INSERT INTO model_credit_accounts ("organizationId", "mode", "balanceMicros", "updatedAt")
     VALUES ('demo', 'credits', 100, now());
     INSERT INTO model_credit_lots (id, "organizationId", "amountMicros", "availableMicros", "allowedKinds")
     VALUES ('invented-lot', 'demo', 100, 100, ARRAY['model']);`,
  );
  const wrapper = file(
    "docker",
    `#!/bin/bash
set -eu
export PATH="\${PATH#*:}"
credit="$(dirname "$0")/late-credit.sql"
if [ "$1" != stop ] || [ ! -f "$credit" ]; then exec docker "$@"; fi
docker "$@"
db=$(docker ps -q --filter 'label=com.docker.compose.project=${project}' --filter 'label=com.docker.compose.service=postgres')
docker exec -i "$db" psql -XAtqv ON_ERROR_STOP=1 -U postgres -d '${database}' < "$credit"
rm "$credit"
`,
  );
  chmodSync(wrapper, 0o700);
  return startUpdate("return", [...args, apply], { env: { PATH: `${dir}:${process.env.PATH}` } });
}

export function creditReturn() {
  const deployed = VERSIONS.first.deployed;
  const next = envFile("env-credit-next", deployed);
  const jump = between("first", "third", { to: next });
  const record = () => readUpdate(parseUpdate(jump, {}));
  const forward = () => {
    update("check", jump);
    update("apply", [...jump, apply]);
    update("open", [...jump, apply]);
    mustBe("third", true);
  };

  step("The first return leaves the credit kinds migration in the database on 0.47.1");
  forward();
  update("return", [...jump, apply]);
  mustBe("first", true);
  forward();
  assert.ok(record().applied.includes(kinds));
  assert.ok(!Object.hasOwn(VERSIONS.first.migrations, kinds));

  step("A credit written while closing with the reduced list reopens the new version");
  const late = returnWithLateCredit(jump);
  assert.equal(late.status, 1, late.output);
  assert.match(late.output, refused);
  mustBe("third", true);
  assert.equal(record().phase, "open");
  assert.equal(spendable(), "1");
  console.log(
    "  Return refused after closing. The new version reopened with the credit and its reduced list.",
  );

  step("A spendable restricted credit prevents a return to 0.47.1 before stopping it");
  update("return", [...jump, apply], refused);
  mustBe("third", true);
  assert.equal(record().phase, "open");
  console.log("  Return to 0.47.1 refused with the new version still open.");

  step("A failed update returns to the credit-aware version and keeps the credit");
  const patch = between("third", "sick", {
    from: next,
    to: envFile("env-credit-patch", record().applied.join(",")),
  });
  update("check", patch);
  const failed = startUpdate("apply", [...patch, apply]);
  assert.equal(failed.status, 1, failed.output);
  assert.match(failed.output, /The site is open again with the version from before/);
  assert.doesNotMatch(failed.output, refused);
  mustBe("third", true);
  assert.equal(spendable(), "1");
  console.log("  Automatic return opened the credit-aware version with its credit intact.");

  step("An explicit backup restore opens 0.47.1 and leaves the credit in the database set aside");
  const restored = update("return", [...jump, apply, "--from-backup"]);
  assert.match(restored, /The database of the new version was set aside/);
  mustBe("first", true);
  assert.equal(spendable(), "0");
  const aside = databases().filter((name) => name.startsWith(`${database}_aside_`));
  assert.equal(aside.length, 1);
  assert.equal(spendable(aside[0]), "1");
  console.log(
    "  Backup restored and 0.47.1 reopened. The credit remains in the database set aside.",
  );
}
