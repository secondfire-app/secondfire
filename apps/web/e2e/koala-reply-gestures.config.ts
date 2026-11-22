import { defineConfig } from "@playwright/test";

// Koala fork, rispondere a un messaggio dal telefono: Chrome emulating an iPhone, with real
// touches, on the standalone fixture server.
const port = Number(process.env.WEB_PORT ?? 55987);
export default defineConfig({
  testDir: ".",
  testMatch: "koala-reply-gestures.spec.ts",
  workers: 1,
  timeout: 60_000,
  reporter: "list",
  use: {
    channel: "chrome",
    baseURL: `http://127.0.0.1:${port}`,
    timezoneId: "Europe/Rome",
    locale: "it-IT",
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
