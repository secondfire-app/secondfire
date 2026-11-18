// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getActiveUiLocale, resetI18nForTests, setUiLocale } from "./i18n/i18n";
import { useInbox } from "./inbox/use-inbox";

const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  userId: 0,
  generation: 0,
  locale: "de" as string | null,
}));
vi.mock("./api/api", () => ({
  currentApiBase: () => "https://example.test",
  selectedSpaceId: () => "space-test",
  rpc: state.rpc,
}));
vi.mock("./api/api-server", () => ({ selectInitialSpace: async () => true }));
vi.mock("./i18n/device-timezone", () => ({ checkDeviceTimezone: async () => undefined }));
vi.mock("./notifications/app-badge", () => ({ appBadgeGeneration: () => 0 }));
vi.mock("./billing/billing", () => ({ isPaywallShown: () => false }));
vi.mock("./spaces/organizations", () => ({ ensureOrganizations: async () => undefined }));
vi.mock("./billing/referral", () => ({
  forgetReferrals: () => undefined,
  rememberReferral: () => undefined,
}));
vi.mock("./inbox/saved-chats", () => ({ saveInbox: () => undefined }));
vi.mock("./api/session", () => ({ currentSessionGeneration: () => state.generation }));
vi.mock("expo-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("expo-secure-store", () => ({ setItemAsync: vi.fn(async () => undefined) }));
vi.mock("./i18n/ui-direction", () => ({ applyMobileUiDirection: vi.fn() }));

const host = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let load: () => Promise<unknown>;
function Inbox() {
  const inbox = useInbox({ current: { busy: false, recoveryId: null } });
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
it("preserves and reports an explicit local choice", async () => {
  await setUiLocale("es");
  await act(async () => {
    await load();
  });
  expect(getActiveUiLocale()).toBe("es");
  expect(state.rpc).toHaveBeenCalledWith("preferences/update", { locale: "es" });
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
