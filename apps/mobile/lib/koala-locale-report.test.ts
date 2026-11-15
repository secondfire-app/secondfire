import { beforeEach, expect, it, vi } from "vitest";
import { reportCurrentUiLocale } from "./koala-locale-report";
import { localeScope } from "./koala-locale-scope";

const state = vi.hoisted(() => ({ locale: "es", rpc: vi.fn(async () => ({})) }));
vi.mock("./api", () => ({ rpc: state.rpc }));
vi.mock("./i18n", () => ({
  getExplicitUiLocale: () => state.locale,
  getActiveUiLocale: () => state.locale,
}));

beforeEach(() => {
  localeScope.setUser(null);
  localeScope.setUser("alice", "https://one.test");
  state.locale = "es";
  state.rpc.mockClear();
});

it("does not report a picker write that completed after another account arrived", async () => {
  const generation = localeScope.generation();
  localeScope.setUser("bob", "https://one.test");
  await reportCurrentUiLocale(generation);
  expect(state.rpc).not.toHaveBeenCalled();
});

it("does not repeat an in-flight report against a replacement session", async () => {
  let release!: () => void;
  state.rpc.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve({});
      }),
  );
  const reporting = reportCurrentUiLocale(localeScope.generation());
  expect(state.rpc).toHaveBeenCalledExactlyOnceWith("preferences/update", { locale: "es" });
  localeScope.setUser("bob", "https://one.test");
  state.locale = "it";
  release();
  await reporting;
  expect(state.rpc).toHaveBeenCalledTimes(1);
});
