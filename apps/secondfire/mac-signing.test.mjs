import assert from "node:assert/strict";
import { homedir } from "node:os";
import path from "node:path";
import test from "node:test";
import { macSigningOptions, signingIdentity } from "./mac-signing.mjs";

const development = { SECONDFIRE_MAC_APPLE_DEVELOPMENT_SHA1: "abcd1234".repeat(5) };
const dedicated = {
  SECONDFIRE_MAC_SIGNING_IDENTITY: "Test signer",
  SECONDFIRE_MAC_SIGNING_KEYCHAIN: "/example/signing.keychain-db",
};

test("Apple Development selects the login keychain without unlocking or locking it", () => {
  assert.deepEqual(signingIdentity(development), {
    identity: "ABCD1234".repeat(5),
    keychain: path.join(homedir(), "Library/Keychains/login.keychain-db"),
    mode: "apple-development",
  });
});

test("a blank Apple Development fingerprint stops the build before ad hoc signing", () => {
  assert.throws(
    () => signingIdentity({ SECONDFIRE_MAC_APPLE_DEVELOPMENT_SHA1: "   " }),
    /SECONDFIRE_MAC_APPLE_DEVELOPMENT_SHA1.*40-digit hex fingerprint/,
  );
});

test("a development build rejects names, partial hashes and ambiguous keychains", () => {
  for (const value of ["Apple Development", "a".repeat(39), "x".repeat(40), "-"]) {
    assert.throws(() => signingIdentity({ SECONDFIRE_MAC_APPLE_DEVELOPMENT_SHA1: value }));
  }
  for (const [key, value] of Object.entries(dedicated)) {
    assert.throws(() => signingIdentity({ ...development, [key]: value }));
  }
});

test("only complete dedicated settings opt into password and lock handling", () => {
  assert.deepEqual(signingIdentity(dedicated), {
    identity: dedicated.SECONDFIRE_MAC_SIGNING_IDENTITY,
    keychain: dedicated.SECONDFIRE_MAC_SIGNING_KEYCHAIN,
    mode: "dedicated",
  });
  assert.throws(() => signingIdentity({ ...dedicated, SECONDFIRE_MAC_SIGNING_KEYCHAIN: "" }));
  assert.throws(() => signingIdentity({ ...dedicated, SECONDFIRE_MAC_SIGNING_IDENTITY: "-" }));
  assert.deepEqual(macSigningOptions(signingIdentity({})), { identity: "-" });
});
