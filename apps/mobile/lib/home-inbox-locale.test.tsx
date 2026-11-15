// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getActiveUiLocale, resetI18nForTests, setUiLocale } from "./i18n";
import { useHomeInbox } from "./use-home-inbox";

const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  userId: 0,
  generation: 0,
  locale: "de" as string | null | undefined,
}));
vi.mock("./api", () => ({
  currentApiBase: () => "https://example.test",
  selectedSpaceId: () => "space-test",
  rpc: state.rpc,
}));
vi.mock("./api-server", () => ({ selectInitialSpace: async () => true }));
vi.mock("./app-badge", () => ({ appBadgeGeneration: () => 0 }));
vi.mock("./billing", () => ({ isPaywallShown: () => false }));
vi.mock("./organizations", () => ({ ensureOrganizations: async () => undefined }));
vi.mock("./referral", () => ({
  forgetReferrals: () => undefined,
  rememberReferral: () => undefined,
}));
vi.mock("./saved-chats", () => ({ saveInbox: () => undefined }));
vi.mock("./session", () => ({ currentSessionGeneration: () => state.generation }));
vi.mock("expo-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("expo-secure-store", () => ({ setItemAsync: vi.fn(async () => undefined) }));
vi.mock("./ui-direction", () => ({ applyMobileUiDirection: vi.fn() }));

const host = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let load: () => Promise<unknown>;
function Inbox() {
  const inbox = useHomeInbox({ current: { busy: false, recoveryId: null } });
  load = inbox.loadBots;
  return null;
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state.userId++;
  state.locale = "de";
  state.rpc.mockReset().mockImplementation(async (route: string) => {
    if (route === "me")
      return {
        userId: `user-${state.userId}`,
        spaceId: "space-test",
        name: "Prova",
        billingEnabled: false,
        locale: state.locale,
      };
    if (route === "spaces/list")
      return { current: { id: "space-test", bots: [], botSections: [], groups: [] }, spaces: [] };
    return {};
  });
  resetI18nForTests("it");
  root = createRoot(host);
  act(() => root.render(<Inbox />));
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it("adopts account language without writing the default back to the server", async () => {
  await act(async () => {
    await load();
  });
  expect(getActiveUiLocale()).toBe("de");
  expect(state.rpc.mock.calls.filter(([route]) => route === "preferences/update")).toEqual([]);
});
it("does not report Italian when neither account nor device has a choice", async () => {
  state.locale = null;
  await act(async () => {
    await load();
  });
  expect(getActiveUiLocale()).toBe("it");
  expect(state.rpc.mock.calls.filter(([route]) => route === "preferences/update")).toEqual([]);
});
it("adopts the server language before a choice without a verified owner", async () => {
  await setUiLocale("es");
  await act(async () => {
    await load();
  });
  expect(getActiveUiLocale()).toBe("de");
  expect(state.rpc.mock.calls.filter(([route]) => route === "preferences/update")).toEqual([]);
});

it("reads the account language again after a new sign-in to the same account", async () => {
  await act(async () => {
    await load();
  });
  expect(getActiveUiLocale()).toBe("de");
  state.generation++;
  state.locale = "es";
  await act(async () => {
    await load();
  });
  expect(getActiveUiLocale()).toBe("es");
  expect(state.rpc.mock.calls.filter(([route]) => route === "preferences/update")).toEqual([]);
});

it("keeps a local choice usable with a server that does not report its locale", async () => {
  state.locale = undefined;
  await act(async () => {
    await load();
  });
  await setUiLocale("es");
  expect(getActiveUiLocale()).toBe("es");
  expect(state.rpc.mock.calls.filter(([route]) => route === "preferences/update")).toEqual([]);
});
