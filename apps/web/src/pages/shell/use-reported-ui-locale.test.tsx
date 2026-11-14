// @vitest-environment jsdom
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  activateUiLocale,
  getActiveUiLocale,
  setCatalogLoadersForTests,
  setUiLocale,
} from "../../lib/i18n";
import type { createSpaceRpc } from "../../lib/rpc";
import { UI_LOCALES } from "../../lib/ui-locale";
import { useReportedUiLocale } from "./use-reported-ui-locale";

let container: HTMLDivElement;
let root: Root;
const update = vi.fn(async () => ({}));
const rpc = { preferences: { update } } as unknown as ReturnType<typeof createSpaceRpc>;

function Reporter({ saved }: { saved: string | null | undefined }) {
  useReportedUiLocale(rpc, saved);
  return null;
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setCatalogLoadersForTests(
    Object.fromEntries(
      UI_LOCALES.map((locale) => [locale, async () => ({ messages: {} })]),
    ) as never,
  );
  localStorage.clear();
  await activateUiLocale("it");
  update.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setCatalogLoadersForTests(null);
  delete window.rakazoDesktop;
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("saves the app language when the account has another, then each one picked", async () => {
  await setUiLocale("es");
  act(() => root.render(<Reporter saved="en" />));
  expect(update).toHaveBeenCalledWith({ locale: "es" });

  await act(() => setUiLocale("de"));
  expect(update).toHaveBeenLastCalledWith({ locale: "de" });
  expect(update).toHaveBeenCalledTimes(2);
});

it("leaves a matching account and an older server alone", async () => {
  await setUiLocale("es");
  act(() => root.render(<Reporter saved="es" />));
  act(() => root.render(<Reporter saved={undefined} />));
  await act(() => activateUiLocale("fr"));
  expect(update).not.toHaveBeenCalled();
});

it.each([false, true])(
  "adopts the account language without a local choice (desktop %s)",
  async (desktop) => {
    const nativeSet = vi.fn(async () => undefined);
    if (desktop) window.rakazoDesktop = { locale: { set: nativeSet } } as never;
    await act(async () => root.render(<Reporter saved="de" />));
    expect(getActiveUiLocale()).toBe("de");
    expect(document.documentElement.lang).toBe("de");
    expect(localStorage.getItem("rakazo.uiLocale")).toBeNull();
    expect(update).not.toHaveBeenCalled();
    if (desktop) expect(nativeSet).toHaveBeenLastCalledWith("de");
    await act(() => setUiLocale("en"));
    expect(update).toHaveBeenCalledExactlyOnceWith({ locale: "en" });
  },
);

it("does not save the Italian default to an account without a language", async () => {
  await act(async () => root.render(<Reporter saved={null} />));
  expect(getActiveUiLocale()).toBe("it");
  expect(update).not.toHaveBeenCalled();
});

it("keeps a saved local choice when account language arrives", async () => {
  localStorage.setItem("rakazo.uiLocale", "es");
  await activateUiLocale("es");
  await act(async () => root.render(<Reporter saved="de" />));
  expect(getActiveUiLocale()).toBe("es");
  expect(update).toHaveBeenCalledExactlyOnceWith({ locale: "es" });
});
