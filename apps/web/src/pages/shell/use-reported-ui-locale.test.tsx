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
  setUiLocaleUser,
} from "../../lib/i18n";
import { localeScope } from "../../lib/koala-locale-scope";
import type { createSpaceRpc } from "../../lib/rpc";
import { signOut } from "../../lib/sign-out";
import { UI_LOCALES } from "../../lib/ui-locale";
import { useReportedUiLocale } from "./use-reported-ui-locale";

let container: HTMLDivElement;
let root: Root;
const update = vi.fn(async () => ({}));
const rpc = { preferences: { update } } as unknown as ReturnType<typeof createSpaceRpc>;

vi.mock("../../lib/auth", () => ({
  authClient: { signOut: async () => ({ error: null }) },
}));
vi.mock("../../lib/call-session", () => ({
  endCallBeforeSignOut: async () => undefined,
  sessionChangedUnderPage: () => false,
  forgetSignedInUser: () => undefined,
}));

function Reporter({
  saved,
  client = rpc,
  userId = "test-user",
}: {
  saved: string | null | undefined;
  client?: typeof rpc;
  userId?: string;
}) {
  useReportedUiLocale(client, saved, userId);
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
  await setUiLocaleUser("test-user");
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
  await act(async () => root.render(<Reporter saved="en" />));
  await act(() => setUiLocale("es"));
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

it("ignores an unowned legacy choice when the account arrives", async () => {
  localStorage.setItem("rakazo.uiLocale", "es");
  await activateUiLocale("es");
  await act(async () => root.render(<Reporter saved="de" />));
  expect(getActiveUiLocale()).toBe("de");
  expect(update).not.toHaveBeenCalled();
});

it.each(["de", "en"])(
  "reports the other tab's explicit choice, never the adopted language (server %s)",
  async (saved) => {
    // Tab B has only adopted the account language; both tabs share localStorage.
    await act(async () => root.render(<Reporter saved="de" />));
    expect(getActiveUiLocale()).toBe("de");
    // Tab A chooses English. Its server write may already have reached B's bootstrap.
    localStorage.setItem(localeScope.key()!, "en");
    await act(async () => root.render(<Reporter saved={saved} client={{ ...rpc }} />));
    expect(update).not.toHaveBeenCalledWith({ locale: "de" });
    if (saved === "de") expect(update).toHaveBeenCalledExactlyOnceWith({ locale: "en" });
    else expect(update).not.toHaveBeenCalled();
  },
);

it("does not replay this tab's older choice after another tab chooses a new one", async () => {
  await setUiLocale("es");
  await act(async () => root.render(<Reporter saved="es" />));
  localStorage.setItem(localeScope.key()!, "en");
  await act(async () => root.render(<Reporter saved="es" client={{ ...rpc }} />));
  expect(update).toHaveBeenCalledExactlyOnceWith({ locale: "en" });
});

it("clears the first person's choice at sign-out and adopts the next account", async () => {
  vi.stubGlobal("location", { assign: vi.fn(), reload: vi.fn() });
  await setUiLocale("es");
  await act(async () => root.render(<Reporter saved="es" />));
  await signOut("/sign-in");
  expect(localStorage.getItem("rakazo.uiLocale")).toBeNull();
  await setUiLocaleUser("next-person");
  await act(async () =>
    root.render(<Reporter key="next-person" userId="next-person" saved="de" />),
  );
  expect(getActiveUiLocale()).toBe("de");
  expect(update).not.toHaveBeenCalled();
});
