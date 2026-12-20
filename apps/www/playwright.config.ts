import { defineConfig, devices } from "@playwright/test";
import { legacySite } from "./scripts/website/edition"; // SECONDFIRE: website
import { resolveWwwPort } from "./www-port.mjs";

const port = resolveWwwPort();
const baseURL = process.env.PLAYWRIGHT_WWW_BASE_URL ?? `http://127.0.0.1:${port}`;
const webServerEnv: Record<string, string> = { RAKAZO_GITHUB_API: "offline" };
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined) webServerEnv[key] = value;
}
webServerEnv.RAKAZO_GITHUB_API = "offline";

export default defineConfig({
  testDir: legacySite ? "./e2e" : "./scripts/website/e2e", // SECONDFIRE: website
  outputDir: "../web/test-results/www-marketing",
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [
    ...(process.env.CI ? ([["github"]] as const) : []),
    ["list"] as const,
    ["html", { open: "never", outputFolder: "../../playwright-report-www" }] as const,
  ],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: legacySite ? "pnpm dev" : "pnpm dev --ignore-lock", // SECONDFIRE: website
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: webServerEnv,
  },
});
