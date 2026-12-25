import assert from "node:assert/strict";
import test from "node:test";
import { withKeychainInSearchList } from "./mac-keychain-list.mjs";

const LOGIN = "/example/login keychain.keychain-db";
const SIGNING = "/example/signing.keychain-db";

function fakeSecurity(...initial) {
  let list = initial;
  const security = async ([command, flag, domain, action, ...keychains]) => {
    assert.deepEqual([command, flag, domain], ["list-keychains", "-d", "user"]);
    if (action === "-s") list = keychains;
    return list.map((entry) => `    "${entry}"\n`).join("");
  };
  return { security, list: () => list, add: (entry) => list.push(entry) };
}

test("the signing keychain is on the search list only while signing", async () => {
  const fake = fakeSecurity(LOGIN);
  const during = await withKeychainInSearchList(
    SIGNING,
    async () => [...fake.list()],
    fake.security,
  );
  assert.deepEqual(during, [LOGIN, SIGNING]);
  assert.deepEqual(fake.list(), [LOGIN]);
});

test("the search list goes back after a failed signature, keeping what others added", async () => {
  const fake = fakeSecurity(LOGIN);
  await assert.rejects(
    withKeychainInSearchList(
      SIGNING,
      async () => {
        fake.add("/example/other.keychain-db");
        throw new Error("codesign failed");
      },
      fake.security,
    ),
    /codesign failed/,
  );
  assert.deepEqual(fake.list(), [LOGIN, "/example/other.keychain-db"]);
});

test("a keychain already on the list stays there, and an empty list is left alone", async () => {
  const listed = fakeSecurity(SIGNING, LOGIN);
  await withKeychainInSearchList(SIGNING, async () => {}, listed.security);
  assert.deepEqual(listed.list(), [SIGNING, LOGIN]);

  const empty = fakeSecurity();
  await assert.rejects(
    withKeychainInSearchList(SIGNING, async () => assert.fail("signed"), empty.security),
    /search list is empty/,
  );
  assert.deepEqual(empty.list(), []);
});
