// @vitest-environment jsdom
import { flush } from "@secondfire/core/test-async";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { queryClient } from "../query/query";
import { useGroupPeople } from "./secondfire-group-people";

const state = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../api/api", () => ({
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "space-fixture",
  captureApiRequestContext: async () => ({ apiBase: "https://app.example.test", headers: {} }),
  rpc: state.rpc,
}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../platform/app-foreground", () => ({ useAppForeground: () => true }));

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
});

function Screen({ restricted, inGroup = true }: { restricted: boolean; inGroup?: boolean }) {
  const people = useGroupPeople(inGroup, {
    spaceId: "space-fixture",
    webAliasRestricted: restricted,
  });
  return <p>{people?.map((person) => person.name).join()}</p>;
}

it("asks for the group people only where the address allows it, and hides an earlier read", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state.rpc.mockResolvedValue({ members: [{ userId: "giulia", name: "Giulia" }] });
  const host = document.createElement("div");
  const root = createRoot(host);
  const render = async (props: Parameters<typeof Screen>[0]) => {
    await act(async () => root.render(<Screen {...props} />));
    await act(flush);
  };
  try {
    await render({ restricted: true });
    await render({ restricted: false, inGroup: false });
    expect(state.rpc).not.toHaveBeenCalled();

    await render({ restricted: false });
    expect(state.rpc).toHaveBeenCalledOnce();
    expect(host.textContent).toBe("Giulia");

    await render({ restricted: true });
    expect(state.rpc).toHaveBeenCalledOnce();
    expect(host.textContent).toBe("");
  } finally {
    await act(async () => root.unmount());
  }
});
