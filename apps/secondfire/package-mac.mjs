import { execFile, spawn, spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { withKeychainInSearchList } from "./mac-keychain-list.mjs";
import { signingIdentity } from "./mac-signing.mjs";

const exec = promisify(execFile);
const signing = signingIdentity();

async function security(...args) {
  try {
    await exec("/usr/bin/security", args);
  } catch {
    // Child process errors embed the full command, including arguments.
    throw new Error(`Could not ${args[0]} for Secondfire Mac signing.`);
  }
}

function unlockKeychain(password, keychain) {
  const quote = (value) => {
    if (/[\r\n\0]/.test(value)) throw new Error("Invalid input for Secondfire Mac signing.");
    return `"${value.replace(/["\\]/g, "\\$&")}"`;
  };
  // Interactive security reads the command from stdin. Suppress its output on every path.
  const { status } = spawnSync("/usr/bin/security", ["-i"], {
    input: `unlock-keychain -p ${quote(password)} ${quote(keychain)}\n`,
    stdio: ["pipe", "ignore", "ignore"],
  });
  if (status !== 0) throw new Error("Could not unlock-keychain for Secondfire Mac signing.");
}

async function pack() {
  const child = spawn(
    "pnpm",
    [
      "exec",
      "electron-builder",
      "--config",
      "../secondfire/electron-builder.mjs",
      "--mac",
      "dmg",
      "zip",
      "--arm64",
      ...process.argv.slice(2),
      "--publish",
      "never",
    ],
    { cwd: path.resolve(import.meta.dirname, "../desktop"), stdio: "inherit" },
  );
  const interrupt = () => child.kill("SIGINT");
  const terminate = () => child.kill("SIGTERM");
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", terminate);
  process.on("SIGHUP", terminate);
  try {
    await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) =>
        code === 0 ? resolve() : reject(new Error(`Mac packaging ended with ${signal ?? code}.`)),
      );
    });
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
    process.off("SIGHUP", terminate);
  }
}

if (signing?.mode === "dedicated") {
  const { keychain } = signing;
  const password = await readFile(path.join(path.dirname(keychain), "keychain-password"), "utf8");
  try {
    unlockKeychain(password.trimEnd(), keychain);
    await withKeychainInSearchList(keychain, pack);
  } finally {
    await security("lock-keychain", keychain);
  }
} else {
  await pack();
}
