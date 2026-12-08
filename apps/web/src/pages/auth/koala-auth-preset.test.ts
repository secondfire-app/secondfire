import path from "node:path";
import { loadConfigFromFile } from "vite";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

it.each([
  ["1", "true"],
  ["0", "false"],
])("sets the web build flag for KOALA_PILOT=%s", async (preset, expected) => {
  vi.stubEnv("KOALA_PILOT", preset);
  const configPath = path.resolve("apps/web/vite.config.ts");
  const result = await loadConfigFromFile({ command: "build", mode: "production" }, configPath);
  expect(result?.config.define?.["import.meta.env.KOALA_PILOT"]).toBe(expected);
});
