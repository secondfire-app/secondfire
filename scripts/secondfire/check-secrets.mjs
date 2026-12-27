import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import {
  encryptionKeyWarning,
  resolveAuthSecret,
  resolveEncryptionKey,
  resolveMeetingSigningKey,
  resolveScreenProxySecret,
  resolveSupervisorToken,
  resolveUpdaterToken,
} from "../../packages/core/src/node/secrets-guard.ts";

// Parse as data. Never load an install file into the checker's own environment.
const checks = {
  BETTER_AUTH_SECRET: resolveAuthSecret,
  ENCRYPTION_KEY: resolveEncryptionKey,
  SCREEN_PROXY_SECRET: resolveScreenProxySecret,
  SANDBOX_SUPERVISOR_TOKEN: resolveSupervisorToken,
  MEETING_SIGNING_KEY: resolveMeetingSigningKey,
  RAKAZO_UPDATER_TOKEN: resolveUpdaterToken,
};

function check(file) {
  const values = parseEnv(readFileSync(file, "utf8"));
  const env = Object.fromEntries(Object.keys(checks).map((name) => [name, values[name]]));
  const required = new Set(["BETTER_AUTH_SECRET", "ENCRYPTION_KEY", "SCREEN_PROXY_SECRET"]);
  if (values.SANDBOX_SUPERVISOR_URL) required.add("SANDBOX_SUPERVISOR_TOKEN");
  if (values.RAKAZO_UPDATER_URL) required.add("RAKAZO_UPDATER_TOKEN");
  for (const [name, resolve] of Object.entries(checks)) {
    if (!required.has(name) && !env[name]) continue;
    try {
      const value = resolve(env);
      if (!/\$[A-Za-z_{]/.test(value) && (name !== "ENCRYPTION_KEY" || !encryptionKeyWarning(env)))
        continue;
    } catch {
      // Only fixed field names may leave this process, even on validation errors.
    }
    process.stderr.write(`${name}\n`);
    process.exitCode = 1;
  }
}

try {
  check(process.argv[2] ?? 0);
} catch {
  process.exitCode = 2;
}
