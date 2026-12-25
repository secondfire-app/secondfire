import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import { promisify } from "node:util";

const exec = promisify(execFile);
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];

async function runSecurity(args) {
  return (await exec("/usr/bin/security", args)).stdout;
}

/** The user's keychain search list, as `security` prints it: one quoted path per line. */
function parseList(output) {
  return output
    .split("\n")
    .map((line) => /^\s*"(.*)"\s*$/.exec(line)?.[1])
    .filter(Boolean);
}

function samePath(a, b) {
  const real = (file) => {
    try {
      return realpathSync(file);
    } catch {
      return file;
    }
  };
  return real(a) === real(b);
}

/**
 * codesign finds an identity only in a keychain on the user's search list. The signing keychain
 * joins the list while `work` runs and leaves it afterwards, also after an error or a signal.
 * A keychain already on the list stays there.
 */
export async function withKeychainInSearchList(keychain, work, security = runSecurity) {
  const list = async () => parseList(await security(["list-keychains", "-d", "user"]));
  const set = (keychains) => security(["list-keychains", "-d", "user", "-s", ...keychains]);
  const before = await list();
  if (before.length === 0) {
    throw new Error("The keychain search list is empty. Nothing was changed or signed.");
  }
  if (before.some((entry) => samePath(entry, keychain))) return work();

  let stoppedBy;
  const stop = (signal) => {
    stoppedBy ??= signal;
  };
  for (const signal of SIGNALS) process.on(signal, stop);
  try {
    await set([...before, keychain]);
    if (stoppedBy) throw new Error(`Mac packaging stopped by ${stoppedBy}.`);
    return await work();
  } finally {
    try {
      // Start from the list as it is now: another program may have changed it meanwhile.
      await set((await list()).filter((entry) => !samePath(entry, keychain)));
    } catch {
      console.error(
        `Could not restore the keychain search list. Run:\nsecurity list-keychains -d user -s ${before.map((entry) => `"${entry}"`).join(" ")}`,
      );
      process.exitCode = 1;
    }
    for (const signal of SIGNALS) process.off(signal, stop);
  }
}
