import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { signingIdentity } from "./mac-signing.mjs";

const exec = promisify(execFile);
const signing = signingIdentity();

async function security(...args) {
  try {
    await exec("/usr/bin/security", args);
  } catch {
    // Child process errors embed the full command, including arguments.
    throw new Error(`Could not ${args[0]} for Koala Mac signing.`);
  }
}

async function pack() {
  const child = spawn(
    "pnpm",
    [
      "exec",
      "electron-builder",
      "--config",
      "../koala-pilot/electron-builder.mjs",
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
  }
}

if (signing) {
  const { keychain } = signing;
  const password = await readFile(path.join(path.dirname(keychain), "keychain-password"), "utf8");
  try {
    await security("unlock-keychain", "-p", password.trimEnd(), keychain);
    await pack();
  } finally {
    await security("lock-keychain", keychain);
  }
} else {
  await pack();
}
