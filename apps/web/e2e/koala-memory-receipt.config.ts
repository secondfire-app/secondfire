import { defineConfig } from "@playwright/test";

const port = Number(process.env.WEB_PORT ?? 55837);
export default defineConfig({
  testDir: ".",
  testMatch: "koala-memory-receipt-shell.spec.ts",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    channel: "chrome",
    baseURL: `http://127.0.0.1:${port}`,
    timezoneId: "Europe/Rome",
    screenshot: "only-on-failure",
  },
  webServer: {
    cwd: new URL("..", import.meta.url).pathname,
    command: `pnpm exec vite --config e2e/koala-appearance.vite.ts --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
