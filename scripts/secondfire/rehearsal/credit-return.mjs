import assert from "node:assert/strict";
import { once } from "node:events";
import { chmodSync } from "node:fs";
import { createConnection, createServer } from "node:net";
import { parseUpdate, readUpdate } from "../update-lib.mjs";
import { apply, database, dir, file, id, port, step } from "./small-install.mjs";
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
const credit = `INSERT INTO organization (id, name, slug, "createdAt")
  VALUES ('demo', 'Demo', 'demo', now()) ON CONFLICT (id) DO NOTHING;
  INSERT INTO model_credit_accounts ("organizationId", "mode", "balanceMicros", "updatedAt")
  VALUES ('demo', 'credits', 100, now()) ON CONFLICT ("organizationId") DO NOTHING;
  INSERT INTO model_credit_lots (id, "organizationId", "amountMicros", "availableMicros", "allowedKinds")
  VALUES ('invented-lot', 'demo', 100, 100, ARRAY['model'])
  ON CONFLICT (id) DO UPDATE SET "availableMicros" = 100;`;
const spendable = (name = database) =>
  sql(
    `SELECT count(*) FROM model_credit_lots WHERE id = 'invented-lot' AND "availableMicros" > 0`,
    name,
  );

/** An already-running writer finishes after the front door stopped. */
function returnWithLateCredit(args, fault = "") {
  if (fault !== "unbound") file("late-credit.sql", credit);
  file("unbound-door.yml", "services:\n  door:\n    ports: !reset []\n");
  const wrapper = file(
    "docker",
    `#!/bin/bash
set -eu
export PATH="\${PATH#*:}"
credit="$(dirname "$0")/late-credit.sql"
fault='${fault}'
if [ "$fault" = unbound ] && [[ " $* " == *" --project-name ${id}-door "* ]]; then
  args=("$@")
  for ((i=1; i<\${#args[@]}; i++)); do
    if [ "\${args[i]}" = up ]; then
      exec docker "\${args[@]:0:i}" -f "$(dirname "$0")/unbound-door.yml" "\${args[@]:i}"
    fi
  done
fi
if [ "$fault" = image ] && [ ! -f "$credit" ] && [[ "$*" == *'sha256sum */migration.sql'* ]]; then
  exit 1
fi
if [ "$1" != stop ]; then exec docker "$@"; fi
docker "$@"
if [ -f "$credit" ]; then
  db=$(docker ps -q --filter 'label=com.docker.compose.project=${project}' --filter 'label=com.docker.compose.service=postgres')
  docker exec -i "$db" psql -XAtqv ON_ERROR_STOP=1 -U postgres -d '${database}' < "$credit"
  rm "$credit"
elif [ "$fault" = killed ]; then
  kill -KILL "$PPID"
fi
`,
  );
  chmodSync(wrapper, 0o700);
  return startUpdate("return", [...args, apply], { env: { PATH: `${dir}:${process.env.PATH}` } });
}

function automaticOldReturn(next) {
  step("A failed update that never opened returns to 0.47.1 even with a credit already present");
  sql(credit);
  const fromOld = between("first", "sick", { to: next });
  update("check", fromOld);
  const failedBeforeOpen = startUpdate("apply", [...fromOld, apply]);
  assert.equal(failedBeforeOpen.status, 1, failedBeforeOpen.output);
  assert.match(failedBeforeOpen.output, /The site is open again with the version from before/);
  assert.doesNotMatch(failedBeforeOpen.output, refused);
  mustBe("first", true);
  assert.equal(spendable(), "1");
  console.log("  The automatic return opened 0.47.1 with the existing credit intact.");
}

export async function creditReturn() {
  const deployed = VERSIONS.first.deployed;
  const next = envFile("env-credit-next", deployed);
  const jump = between("first", "third", { to: next });
  const record = () => readUpdate(parseUpdate(jump, {}));
  const reopened = async () => {
    const resumed = startUpdate("return", [...jump, apply]);
    assert.equal(resumed.status, 1, resumed.output);
    assert.match(resumed.output, refused);
    assert.equal(record().phase, "open", resumed.output);
    mustBe("third", true);
    await Promise.all(
      [port, port + 1].map(async (published) => {
        const socket = createConnection({ host: "127.0.0.1", port: published });
        try {
          await once(socket, "connect", { signal: AbortSignal.timeout(2000) });
        } finally {
          socket.destroy();
        }
      }),
    );
    assert.equal(spendable(), "1");
  };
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

  step("Repeat a return killed after the site closed and the credit arrived");
  const spend = () => sql('UPDATE model_credit_lots SET "availableMicros" = 0');
  spend();
  const killed = returnWithLateCredit(jump, "killed");
  assert.equal(killed.signal, "SIGKILL", killed.output);
  assert.equal(record().phase, "returning");
  await reopened();

  step("Repeat a return after the previous image becomes readable again");
  spend();
  const unreadable = returnWithLateCredit(jump, "image");
  assert.match(unreadable.output, /migrations inside the image .* cannot be read/);
  assert.equal(record().phase, "returning");
  await reopened();

  step("An occupied or unbound front door keeps the return retryable");
  spend();
  assert.equal(returnWithLateCredit(jump, "killed").signal, "SIGKILL");
  const blocker = createServer();
  try {
    await once(blocker.listen(port + 1, "127.0.0.1"), "listening");
    const occupied = startUpdate("return", [...jump, apply]);
    assert.equal(occupied.status, 1, occupied.output);
    assert.match(occupied.output, /address already in use/, occupied.output);
    assert.equal(record().phase, "returning");
  } finally {
    if (blocker.listening) await new Promise((resolve) => blocker.close(resolve));
  }
  const unbound = returnWithLateCredit(jump, "unbound");
  assert.equal(unbound.status, 1, unbound.output);
  assert.match(unbound.output, /door.*not reachable/, unbound.output);
  assert.equal(record().phase, "returning");
  await reopened();
  console.log("  The return reopened both site ports after the front door could bind again.");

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

  automaticOldReturn(next);
}
