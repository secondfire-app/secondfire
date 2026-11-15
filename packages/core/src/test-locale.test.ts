import { afterEach, expect, it, vi } from "vitest";
import { registerTestLocaleReset, resetApplicationLocalesForTests } from "./test-locale.js";

afterEach(() => vi.unstubAllEnvs());

it.each(["production", "development", undefined])(
  "rejects test preparation when NODE_ENV is %s",
  (environment) => {
    vi.stubEnv("NODE_ENV", environment);
    expect(() => resetApplicationLocalesForTests()).toThrow(
      "Test locale preparation requires NODE_ENV=test",
    );
  },
);

it("leaves production registration inactive and resets registered test state", () => {
  const productionReset = vi.fn();
  vi.stubEnv("NODE_ENV", "production");
  registerTestLocaleReset(productionReset);
  vi.stubEnv("NODE_ENV", "test");
  const testReset = vi.fn();
  registerTestLocaleReset(testReset);
  resetApplicationLocalesForTests();
  expect(productionReset).not.toHaveBeenCalled();
  expect(testReset).toHaveBeenCalledOnce();
});
