import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

function preset(env) {
  const printed = execFileSync("/bin/sh", ["-c", ". apps/secondfire/deployment.sh && env -0"], {
    cwd: root,
    env: { PATH: "/usr/bin:/bin", ...env },
    encoding: "utf8",
  });
  return new Map(
    printed
      .split("\0")
      .filter(Boolean)
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
  );
}

test("the preset asks no public site about releases or plugins until somebody turns it on", () => {
  for (const name of ["RELEASE_CHECK_ENABLED", "PLUGIN_REGISTRIES_ENABLED"]) {
    assert.equal(preset({}).get(name), "false");
    assert.equal(preset({ [name]: "true" }).get(name), "true");
  }
});

test("the preset clears every way to take payments and leaves Telegram Business to the installer", () => {
  const payments = ["STRIPE_SECRET_KEY", "STORE_BILLING_CONFIG", "APP_STORE_BILLING_CONFIG"];
  const env = preset({
    ...Object.fromEntries(payments.map((name) => [name, "placeholder"])),
    TELEGRAM_BUSINESS_MODE: "true",
  });
  for (const name of payments) assert.equal(env.has(name), false, name);
  assert.equal(env.get("TELEGRAM_BUSINESS_MODE"), "true");
});
