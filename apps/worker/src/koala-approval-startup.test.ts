import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { koalaWorkerRuntimeEnv } from "./koala-approval-startup.js";

it.each([undefined, "auto", "ask"])("logs the effective worker approval default for %s", (mode) => {
  const logger = { info: vi.fn() };
  const env = koalaWorkerRuntimeEnv(
    { NODE_ENV: "test", KOALA_DEFAULT_APPROVAL_MODE: mode },
    logger,
  );
  expect(env.defaultApprovalMode).toBe(mode);
  expect(logger.info).toHaveBeenCalledExactlyOnceWith("worker approval default", {
    defaultApprovalMode: mode ?? "auto",
  });
});
it("validates before logging any mode", () => {
  const logger = { info: vi.fn() };
  expect(() =>
    koalaWorkerRuntimeEnv({ NODE_ENV: "test", KOALA_DEFAULT_APPROVAL_MODE: "never" }, logger),
  ).toThrow("KOALA_DEFAULT_APPROVAL_MODE");
  expect(logger.info).not.toHaveBeenCalled();
});
it("documents the optional environment key", () => {
  const keys = readFileSync(new URL("../../../.env.example", import.meta.url), "utf8")
    .split("\n")
    .filter((line) => /^[A-Z_]+=/.test(line))
    .map((line) => line.split("=", 1)[0]);
  expect(keys).toContain("KOALA_DEFAULT_APPROVAL_MODE");
});
