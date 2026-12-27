// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SecondfirePilotSites from "../../app/secondfire-pilot-sites";
import { SecondfirePilotSitesRow } from "../../components/settings/secondfire-pilot-sites-row";
import { queryClient } from "../query/query";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), push: vi.fn() }));
vi.mock("../api/api", () => ({
  rpc: mocks.rpc,
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "space-1",
  captureApiRequestContext: async () => ({
    apiBase: "https://app.example.test",
    sessionGeneration: 1,
    headers: { "x-rakazo-space-id": "space-1" },
  }),
}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../query/screen-query", async () => {
  const { useQuery } = await import("@tanstack/react-query");
  return {
    useScreenQuery: (read: object, options: object) =>
      useQuery({ ...read, ...options } as Parameters<typeof useQuery>[0], queryClient),
  };
});
vi.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ botId: "bot-1" }),
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("react-native", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("../../components/native/glass-title", () => ({ glassHeaderOptions: () => ({}) }));
vi.mock("../../components/native/native-action-button", () => ({
  NativeActionButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("../../components/settings/settings-screen", () => ({
  SettingsScreen: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("../../components/settings/settings-group", () => ({
  SettingsGroup: ({ children }: { children: ReactNode }) => <ul>{children}</ul>,
  SettingsRow: (row: {
    title: string;
    value?: string;
    trailing?: ReactNode;
    onPress?: () => void;
  }) => (
    <li>
      {row.onPress ? (
        <button type="button" onClick={row.onPress}>
          {row.title} {row.value}
        </button>
      ) : (
        row.title
      )}
      {row.trailing}
    </li>
  ),
}));

let host: HTMLDivElement;
let root: Root;
let sites: string[];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  queryClient.clear();
  mocks.rpc.mockImplementation(async (path: string, input: { site: string }) => {
    if (path === "pilot/signIns") return sites.map((site) => ({ site }));
    sites = sites.filter((site) => site !== input.site);
    return { ok: true };
  });
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("shows one row for the sites Pilot is signed in to, and none when there is none", async () => {
  sites = ["https://posta.example", "https://fornitore.example"];
  await act(async () => root.render(<SecondfirePilotSitesRow botId="bot-1" />));
  await vi.waitFor(() => expect(host.textContent).toBe("Sites Pilot is signed in to 2"));
  await act(async () => host.querySelector("button")!.click());
  expect(mocks.push).toHaveBeenCalledWith({
    pathname: "/secondfire-pilot-sites",
    params: { botId: "bot-1" },
  });
  sites = [];
  await act(async () => queryClient.invalidateQueries());
  await vi.waitFor(() => expect(host.innerHTML).toBe(""));
});

it("signs out of the site that was pressed", async () => {
  sites = ["https://posta.example", "https://fornitore.example"];
  await act(async () => root.render(<SecondfirePilotSites />));
  await vi.waitFor(() => expect(host.querySelectorAll("li")).toHaveLength(2));
  await act(async () => host.querySelectorAll("button")[1]!.click());
  await vi.waitFor(() => expect(host.textContent).toBe("posta.exampleSign out"));
  expect(mocks.rpc).toHaveBeenCalledWith(
    "pilot/leave",
    { botId: "bot-1", site: "https://fornitore.example" },
    expect.anything(),
  );
});
