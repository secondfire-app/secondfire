// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { QueryUserProvider } from "../../lib/query/query";
import { createQueryRoot } from "../../lib/query/query-root.test-support";
import { SpaceRpcProvider } from "../../lib/query/space-rpc";
import {
  SecondfireMemoryConsentRequest,
  SecondfireMemoryPrivacySettings,
} from "./secondfire-memory-privacy";

vi.mock("./AccountSettingsOverlay", () => ({
  ComputerSettingsPanel: ({ children }: { children?: ReactNode }) => <>{children}</>,
  GeneralSettingsPanels: () => null,
}));
vi.mock("../../components/computers/CloudComputerSizes", () => ({
  CloudComputerSizes: () => null,
  useCloudComputers: () => ({ data: null, isError: false }),
}));
vi.mock("../../components/computers/ComputerDeviceSettings", () => ({
  ComputerDeviceSettings: () => null,
  useThisComputer: () => ({ thisComputer: null, plainHttp: false }),
  userDevicesQuery: () => ({
    queryKey: ["user:", "userDevices"],
    queryFn: async () => ({ devices: [], phones: [] }),
  }),
}));

import { SettingsOverlay } from "./SettingsOverlay";

it("shows a pending request and updates the same space after grant and withdrawal", async () => {
  const requestId = "48d4afc8-e228-4777-a22a-4f869032a0b6";
  const changes: boolean[] = [];
  let state = "requested";
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const remote = vi.spyOn(globalThis, "fetch").mockImplementation(async (_, init) => {
    expect(new Headers(init?.headers).get("x-rakazo-space-id")).toBe("fixture-space");
    if (init?.method === "POST") {
      const { id, grant } = JSON.parse(String(init.body)) as { id: string; grant: boolean };
      expect(id).toBe(requestId);
      changes.push(grant);
      state = grant ? "granted" : "withdrawn";
    }
    return Response.json({ enabled: true, grants: [{ id: requestId, room: "private", state }] });
  });
  const container = document.createElement("div");
  const root = createQueryRoot(container);
  const open = vi.fn();
  const button = (label: string) =>
    [...container.querySelectorAll("button")].find((item) => item.textContent === label);
  const shown = async (label: string) =>
    vi.waitFor(async () => {
      await act(async () => {});
      expect(button(label)).toBeDefined();
    });

  try {
    await act(async () =>
      root.render(
        <QueryUserProvider value="fixture-user">
          <SpaceRpcProvider spaceId="fixture-space">
            <SecondfireMemoryConsentRequest onOpen={open} />
            <SecondfireMemoryPrivacySettings />
          </SpaceRpcProvider>
        </QueryUserProvider>,
      ),
    );
    await shown("Review consent");
    await act(async () => button("Review consent")?.click());
    expect(open).toHaveBeenCalledOnce();
    await act(async () => button("Allow memory access")?.click());
    await shown("Withdraw consent");
    expect(button("Review consent")).toBeUndefined();
    await act(async () => button("Withdraw consent")?.click());
    await shown("Allow memory access");
    expect(changes).toEqual([true, false]);
    expect(button("Review consent")).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    root.queryClient.clear();
    remote.mockRestore();
    vi.unstubAllGlobals();
  }
});

it.each([
  ["bound shell space", "selected-space", null, "selected-space"],
  ["localStorage selected space", undefined, "selected-space", "selected-space"],
  ["default space", null, null, null],
] as const)(
  "renders Memory privacy inside General settings for a member with %s",
  async (_label, shellSpaceId, storedSpaceId, expectedHeader) => {
    const requestId = "58d4afc8-e228-4777-a22a-4f869032a0b7";
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubEnv("KOALA_PILOT", "1");
    if (storedSpaceId) window.localStorage.setItem("rakazo:space-id", storedSpaceId);
    else window.localStorage.removeItem("rakazo:space-id");
    const consentHeaders: (string | null)[] = [];
    const remote = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/api/koala-pilot/organization-memory/consent")) {
        consentHeaders.push(new Headers(init?.headers).get("x-rakazo-space-id"));
        return Response.json({
          enabled: true,
          grants: [{ id: requestId, room: "private", state: "requested" }],
        });
      }
      return Response.json({});
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createQueryRoot(container);
    const settings = (
      <SettingsOverlay
        name="Member"
        timezone={null}
        onTimezoneChange={async () => undefined}
        labs={[]}
        labsAvailable={[]}
        onLabToggle={async () => undefined}
        onClose={() => undefined}
        section="general"
        onSectionChange={() => undefined}
        shellRpc={{} as never}
      />
    );
    try {
      await act(async () =>
        root.render(
          <QueryUserProvider value="member-user">
            {shellSpaceId === undefined ? (
              settings
            ) : (
              <SpaceRpcProvider spaceId={shellSpaceId}>{settings}</SpaceRpcProvider>
            )}
          </QueryUserProvider>,
        ),
      );
      await vi.waitFor(async () => {
        await act(async () => {});
        expect(document.body.textContent).toContain("Memory privacy");
        expect(document.body.textContent).toContain("Allow memory access");
        expect(document.body.textContent).toContain("Your memory archive");
        expect(document.body.textContent).toContain("Download ZIP");
      });
      expect(consentHeaders).toEqual([expectedHeader]);
    } finally {
      await act(async () => root.unmount());
      root.queryClient.clear();
      container.remove();
      window.localStorage.removeItem("rakazo:space-id");
      remote.mockRestore();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  },
);
