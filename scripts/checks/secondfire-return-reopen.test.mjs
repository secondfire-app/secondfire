import assert from "node:assert/strict";
import test from "node:test";
import { acceptDeployedList, reopenAfterRestrictedCredit } from "../secondfire/update-lib.mjs";

const ran = "20260101000000_ran";
const held = "20260202000000_held";
const list = "RAKAZO_DEPLOYED_MIGRATIONS";

/** The reduced-list check: an omitted migration is allowed only when `waiting` names it. */
function requireListReduced(_side, stack, image, waiting) {
  const all = [...image.keys()].sort();
  const known = (stack.services.migrate.environment?.[list] ?? "").split(",").sort();
  const omitted = all.filter((name) => !known.includes(name));
  const kept = all.filter((name) => !omitted.includes(name));
  const allowed = omitted.length ? waiting() : [];
  if (known.join() !== kept.join() || omitted.some((name) => !allowed.includes(name)))
    throw new Error(`${list} is not the list of the version in use.`);
  return { known: kept, held: omitted };
}

function rehearsal() {
  const image = new Map([
    [ran, "aa"],
    [held, "bb"],
  ]);
  const stacks = {
    next: {
      side: "new",
      active: ["api", "caddy"],
      services: { migrate: { environment: { [list]: ran } } },
    },
  };
  const opts = { next: { keepOff: [] } };
  const opened = [];
  const written = [];
  const act = {
    loadFrontDoor: () => ({ side: "door", active: ["caddy"] }),
    requireList: requireListReduced,
    servicesToStart: (side, stack) => stack.active.filter((name) => !side.keepOff.includes(name)),
    startOpen: (stack, services) => opened.push([stack.side, services ?? stack.active]),
    writeUpdate: (_opts, state) => written.push(state),
  };
  return { image, stacks, opts, opened, written, act };
}

test("a restricted credit during the return reopens the new version and keeps the held names out", () => {
  const { image, stacks, opts, opened, written, act } = rehearsal();
  const update = { opened: true, phase: "open", from: image, held: [held], fromBackup: false };
  reopenAfterRestrictedCredit(opts, update, stacks, act);
  assert.deepEqual(
    opened.map(([side]) => side),
    ["new", "door"],
  );
  assert.deepEqual(opened[0][1], ["api", "caddy"]);
  assert.equal(written.length, 1);
  assert.equal(written[0].phase, "open");
  assert.equal(written[0].fromBackup, false);
  assert.deepEqual(written[0].held, [held]);
});

test("a list that omits a migration this update did not hold back does not reopen", () => {
  const { image, stacks, opts, opened, act } = rehearsal();
  const update = { opened: true, phase: "open", from: image, held: [], fromBackup: false };
  assert.throws(
    () => reopenAfterRestrictedCredit(opts, update, stacks, act),
    /not the list of the version in use/,
  );
  assert.deepEqual(opened, []);
});

test("a full migration list is unchanged when no held names are passed", () => {
  const present = [held, ran];
  assert.deepEqual(
    acceptDeployedList({
      envFile: "/invented/new.env",
      listed: `${ran},${held}`,
      present,
      waiting: null,
      label: "app:old",
    }),
    [ran, held].sort(),
  );
  assert.throws(
    () =>
      acceptDeployedList({
        envFile: "/invented/new.env",
        listed: ran,
        present,
        waiting: null,
        label: "app:old",
      }),
    /app:old/,
  );
  assert.deepEqual(
    acceptDeployedList({
      envFile: "/invented/new.env",
      listed: ran,
      present,
      waiting: () => [held],
      label: "app:old",
    }),
    [ran],
  );
  assert.throws(
    () =>
      acceptDeployedList({
        envFile: "/invented/new.env",
        listed: ran,
        present,
        waiting: () => [],
        label: "app:old",
      }),
    /app:old/,
  );
});
