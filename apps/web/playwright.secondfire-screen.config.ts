import { defineConfig } from "@playwright/test";

// Each engine has its own rules for the cookies and the connection of a sandboxed page. No API or database.
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/secondfire-pilot-screen.spec.ts",
  workers: 1,
  reporter: "list",
  projects: (["chromium", "firefox", "webkit"] as const).map((browserName) => ({
    name: browserName,
    use: { browserName },
  })),
});
