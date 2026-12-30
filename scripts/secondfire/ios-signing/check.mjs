// Signs the unsigned iPhone app with invented keys and checks every refusal on the way. It adds a
// keychain to the search list, so it runs only on GitHub's disposable Macs. Nothing reaches Apple.
// Usage: node scripts/secondfire/ios-signing/check.mjs <unsigned.zip> <version> <build>
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { inventMaterial, setupPage } from "./material.mjs";

if (process.env.GITHUB_ACTIONS !== "true" || process.platform !== "darwin") {
  console.error("Run this on a GitHub Mac only.");
  process.exit(1);
}
const [archive, version, build] = process.argv.slice(2);
const temp = process.env.RUNNER_TEMP;
const work = mkdtempSync(path.join(temp, "ios-check-"));
const script = "apps/secondfire/ios-testflight.py";
const list = () => execFileSync("security", ["list-keychains", "-d", "user"], { encoding: "utf8" });

const page = setupPage();
const material = async (name, changes) => {
  mkdirSync(path.join(work, name));
  return inventMaterial(path.join(work, name), changes);
};
const good = await material("good");
const { secret } = await page.signingSecret(good.key, good.certificate, good.profile);

// codesign must find who issued a certificate. GitHub's Macs carry Apple's intermediates, so the
// invented authority gets its own keychain in their place.
const authority = path.join(work, "authority.keychain-db");
const lists = [...list().matchAll(/"(.+)"/g)].map((match) => match[1]);
for (const args of [
  ["create-keychain", "-p", "invented", authority],
  ["add-certificates", "-k", authority, path.join(work, "good/authority.pem")],
  ["list-keychains", "-d", "user", "-s", ...lists, authority],
])
  execFileSync("security", args);
const before = list();

function unpack(name) {
  const folder = path.join(work, name);
  mkdirSync(folder);
  execFileSync("ditto", ["-x", "-k", archive, folder]);
  return path.join(folder, "Secondfire.app");
}
const command = (app, ipa, number = build) => [
  "-I",
  script,
  "sign",
  "--app",
  app,
  "--ipa",
  ipa,
  "--version",
  version,
  "--build",
  number,
];
const withSecret = (secret) => ({ ...process.env, SECONDFIRE_IOS_SIGNING: secret });
/** Nothing private may remain, and the user's keychain list must be as it was. */
function leftNothing(what) {
  assert.equal(list(), before, `The keychain search list changed after ${what}.`);
  const left = readdirSync(temp).filter(
    (name) => /^secondfire-ios(-.*)?(\.keychain-db)?$/.test(name) && !name.endsWith(".zip"),
  );
  assert.deepEqual(left, [], `Files were left after ${what}.`);
}
function refused(what, secret, expected, number) {
  const app = unpack(what.replaceAll(" ", "-"));
  const ipa = path.join(work, "refused.ipa");
  const result = spawnSync("python3", command(app, ipa, number), {
    env: withSecret(secret),
    encoding: "utf8",
  });
  assert.equal(result.status, 1, `${what} was accepted.`);
  assert.match(result.stderr, expected);
  assert.equal(existsSync(ipa), false);
  leftNothing(what);
  rmSync(path.dirname(app), { recursive: true });
  console.log(`Refused: ${what}.`);
}

refused("a missing key", "", /SECONDFIRE_IOS_SIGNING secret is missing/);
refused("another build number", secret, /CFBundleVersion/, "2.1");

const app = unpack("signed");
const ipa = path.join(work, "Secondfire.ipa");
const signed = spawnSync("python3", command(app, ipa), {
  env: withSecret(secret),
  encoding: "utf8",
});
const visible = (signed.stdout + signed.stderr)
  .split("\n")
  .filter((line) => !line.startsWith("::add-mask::"))
  .join("\n");
assert.equal(signed.status, 0, visible);
assert.doesNotMatch(visible, /Invented|INVENTED01/, "The log names the account.");
console.log(visible.trim());
leftNothing("a signed app");
console.log(`Signed package: ${(execFileSync("stat", ["-f", "%z", ipa]) / 1e6).toFixed(1)} MB.`);

// One changed byte must break the signature that was just accepted.
execFileSync("ditto", ["-x", "-k", ipa, path.join(work, "changed")]);
const changed = path.join(work, "changed/Payload/Secondfire.app");
execFileSync("codesign", ["--verify", "--deep", "--strict", changed]);
writeFileSync(path.join(changed, "main.jsbundle"), "changed");
assert.notEqual(spawnSync("codesign", ["--verify", "--deep", "--strict", changed]).status, 0);
console.log("Refused: a changed package.");

// A cancelled job: stop as soon as the temporary keychain joins the list.
const child = spawn("python3", command(unpack("cancelled"), path.join(work, "cancelled.ipa")), {
  env: withSecret(secret),
  stdio: "ignore",
});
const ended = new Promise((resolve) => child.once("exit", resolve));
for (let i = 0; i < 600 && child.exitCode === null && list() === before; i++) await delay(20);
assert.notEqual(list(), before, "The keychain never joined the list.");
child.kill("SIGTERM");
assert.notEqual(await ended, 0);
leftNothing("a cancelled signature");
console.log("Cleaned up: a cancelled signature.");

const intermediates = spawnSync(
  "security",
  [
    "find-certificate",
    "-a",
    "-c",
    "Apple Worldwide Developer Relations Certification Authority",
    "-p",
  ],
  { encoding: "utf8" },
);
const units = intermediates.stdout
  .split(/(?=-----BEGIN)/)
  .filter(Boolean)
  .map(
    (pem) =>
      /OU ?= ?(\w+)/.exec(
        execFileSync("/usr/bin/openssl", ["x509", "-noout", "-subject", "-enddate"], {
          input: pem,
          encoding: "utf8",
        }),
      )?.[1],
  );
console.log(`Apple intermediate certificates on this Mac: ${units.join(", ") || "none"}.`);
const help = spawnSync("xcrun", ["altool", "--help"], { encoding: "utf8" });
const text = help.stdout + help.stderr;
for (const option of [
  "--validate-app",
  "--upload-package",
  "--api-key",
  "--api-issuer",
  "--bundle-version",
  "--bundle-short-version-string",
  "--bundle-id",
  "--platform",
  "API_PRIVATE_KEYS_DIR",
  "--apple-id",
])
  console.log(`altool ${text.includes(option) ? "knows" : "DOES NOT KNOW"} ${option}`);
