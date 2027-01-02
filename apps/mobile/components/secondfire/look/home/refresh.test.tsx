// @vitest-environment jsdom
import { deferred, flush } from "@secondfire/core/test-async";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { queryClient, rpcQuery } from "../../../../lib/query/query";
import type { PhoneDay } from "./read";
import { usePhoneDay } from "./read";
import type { PhoneInbox } from "./tabs";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("../../../../lib/api/api", () => ({
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "office",
  subscribeSpaceSelection: () => () => {},
  captureApiRequestContext: async () => ({ apiBase: "https://app.example.test", headers: {} }),
  rpc,
}));
vi.mock("../../../../lib/api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../../../../lib/api/roster-signals", () => ({ useSpaceChanges: () => {} }));
vi.mock("../../../../lib/platform/app-foreground", () => ({ useAppForeground: () => true }));

it("shows the pull indicator only for a gesture, never for a background job update", async () => {
  const root = createRoot(document.createElement("div"));
  const pulled = deferred<void>();
  const background = deferred<{ runs: [] }>();
  const inbox = {
    me: { userId: "reader", spaceId: "office" },
    bots: [],
    groups: [],
    refreshBots: () => pulled.promise,
  } as unknown as PhoneInbox;
  let day: PhoneDay;
  function Home() {
    day = usePhoneDay(inbox);
    return null;
  }
  const key = rpcQuery("runs/list", { filter: "active", home: true }).queryKey;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  rpc.mockResolvedValue({ runs: [] });
  try {
    await act(async () => root.render(<Home />));
    await act(flush);
    expect(day!.jobsKnown).toBe(true);
    rpc.mockReturnValueOnce(background.promise);
    await act(async () => {
      void queryClient.refetchQueries({ queryKey: key, exact: true });
      await flush();
    });
    expect(queryClient.isFetching({ queryKey: key, exact: true })).toBe(1);
    expect(day!.refreshing).toBe(false);
    await act(async () => {
      background.resolve({ runs: [] });
      await flush();
    });
    let finish: Promise<void>;
    await act(async () => {
      finish = day.refresh();
      await flush();
    });
    expect(day!.refreshing).toBe(true);
    await act(async () => {
      pulled.resolve();
      await finish;
    });
    expect(day!.refreshing).toBe(false);
  } finally {
    background.resolve({ runs: [] });
    pulled.resolve();
    await act(async () => root.unmount());
    queryClient.clear();
    vi.unstubAllGlobals();
  }
});
