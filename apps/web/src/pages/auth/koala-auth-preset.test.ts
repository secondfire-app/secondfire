import path from "node:path";
import { loadConfigFromFile } from "vite";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

it.each<[Record<string, string | undefined>, string]>([
  [{ KOALA_PILOT: "1" }, "true"],
  [{ KOALA_PILOT: "0" }, "false"],
  [{ SECONDFIRE_PILOT: "1" }, "true"],
  [{ SECONDFIRE_PILOT: "0" }, "false"],
  [{ SECONDFIRE_PILOT: "0", KOALA_PILOT: "1" }, "false"],
  [{ SECONDFIRE_PILOT: "1", KOALA_PILOT: "0" }, "true"],
  [{ SECONDFIRE_PILOT: "", KOALA_PILOT: "1" }, "true"],
  [{ SECONDFIRE_PILOT: undefined, KOALA_PILOT: "" }, "false"],
])("sets the web build flags for %o", async (env, expected) => {
  vi.stubEnv("SECONDFIRE_PILOT", "");
  if (env.SECONDFIRE_PILOT === undefined) delete process.env.SECONDFIRE_PILOT;
  else vi.stubEnv("SECONDFIRE_PILOT", env.SECONDFIRE_PILOT);

  vi.stubEnv("KOALA_PILOT", "");
  if (env.KOALA_PILOT === undefined) delete process.env.KOALA_PILOT;
  else vi.stubEnv("KOALA_PILOT", env.KOALA_PILOT);
  const configPath = path.resolve("apps/web/vite.config.ts");
  const result = await loadConfigFromFile({ command: "build", mode: "production" }, configPath);
  expect(result?.config.define?.["import.meta.env.SECONDFIRE_PILOT"]).toBe(expected);
  expect(result?.config.define?.["import.meta.env.KOALA_PILOT"]).toBe(expected);
});
