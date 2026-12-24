import { execFileSync } from "node:child_process";
import { disposableDatabaseEnv } from "../cli/postgres.js";

/** The settings of a throwaway Secondfire, and its tables. Before anything of the product loads. */
export function prepareStandIn(database: string) {
  const secret = (use: string) => `synthetic-${use}-secret-at-least-32-characters`;
  Object.assign(process.env, disposableDatabaseEnv(database), {
    SECONDFIRE_PILOT: "1",
    SECONDFIRE_COMPUTER_LAB: "1",
    SECONDFIRE_FREEFALL_BOTS: "[]",
    BETTER_AUTH_SECRET: secret("auth"),
    ENCRYPTION_KEY: secret("encryption"),
    SANDBOX_SUPERVISOR_TOKEN: secret("supervisor"),
    SCREEN_PROXY_SECRET: secret("screen"),
    BETTER_AUTH_URL: "http://127.0.0.1:5173",
    WEB_ORIGIN: "http://127.0.0.1:5173",
    SIGNUPS_ENABLED: "true",
    SIGNUP_ALLOWLIST: "",
    EMAIL_PROVIDER: "none",
    LOG_LEVEL: "error",
    // The stand-in model listens on this machine, as a person's own server would.
    MCP_ALLOW_PRIVATE_ENDPOINT: "true",
  });
  execFileSync("pnpm", ["db:migrate"], { stdio: "pipe", timeout: 600_000 });
}
