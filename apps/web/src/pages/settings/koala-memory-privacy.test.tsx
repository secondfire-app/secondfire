// @vitest-environment jsdom

import { act } from "react";
import { expect, it, vi } from "vitest";
import { QueryUserProvider } from "../../lib/query/query";
import { createQueryRoot } from "../../lib/query/query-root.test-support";
import { SpaceRpcProvider } from "../../lib/query/space-rpc";
import { KoalaMemoryConsentRequest, KoalaMemoryPrivacySettings } from "./koala-memory-privacy";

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
            <KoalaMemoryConsentRequest onOpen={open} />
            <KoalaMemoryPrivacySettings />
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
