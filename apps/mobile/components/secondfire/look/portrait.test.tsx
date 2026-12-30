// @vitest-environment jsdom
import { eyeArcs, portraitArt, portraitRoster, portraitValue } from "@secondfire/core";
import type { ReactNode } from "react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { nativeMotion } from "../../../lib/bots/avatar-animation.test-support";
import { GroupAvatar } from "../../bots/group-avatar";
import { PhonePortraits } from "./context";

vi.mock("react-native", () => ({
  View: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  Text: ({ children }: { children?: ReactNode }) => createElement("span", null, children),
  Image: ({ source }: { source: { uri: string } }) => createElement("img", { src: source.uri }),
  StyleSheet: { create: (value: unknown) => value },
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => undefined }) },
  AccessibilityInfo: {
    isReduceMotionEnabled: async () => true,
    addEventListener: () => ({ remove: () => undefined }),
  },
}));
vi.mock("../../../lib/native/native", () => ({
  native: {},
  useThemedStyles: () => ({}),
  useMobileTokens: () => ({}),
  useResolvedAppearance: () => "light",
}));
vi.mock("../../native/native-symbol", () => ({ NativeSymbol: () => null }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("renders the first pair with a personal photo and the job's eyes, even after the status changes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("EXPO_PUBLIC_SECONDFIRE_PILOT", "1");
  const container = document.createElement("div");
  const root = createRoot(container);
  const photo = "data:image/png;base64,AAAA";
  const job = { id: "orders", name: "Inventory", status: "idle", color: "orange" };
  const bots = [{ ...job, id: "photo", color: photo }, job, { ...job, id: "last" }];
  const portraits = portraitRoster({ spaces: [], current: { id: "office", bots } });
  const art = portraitArt(portraitValue(job), job.id);
  const render = async (status: string) => {
    const members = bots.map(({ id, color }) => ({
      botId: id,
      color,
      status: id === job.id ? status : "idle",
    }));
    await act(async () =>
      root.render(
        <PhonePortraits.Provider value={portraits}>
          <GroupAvatar members={members} />
        </PhonePortraits.Provider>,
      ),
    );
    return Array.from(container.querySelectorAll("path"), (p) => p.getAttribute("data-d"));
  };
  try {
    const watching = await render("idle");
    expect(container.querySelector("img")?.src).toBe(photo);
    expect(container.querySelectorAll("svg")).toHaveLength(1);
    expect(container.textContent).toBe("");
    expect(watching).toContain(art.body);
    expect(watching).toContain(art.eyes);
    expect(nativeMotion.timings).toEqual([]);
    const done = await render("completed");
    expect(done).not.toContain(art.eyes);
    expect(done).toEqual(expect.arrayContaining(eyeArcs(art.shape, "finished")));
    expect(await render("paused")).toEqual(expect.arrayContaining(eyeArcs(art.shape, "paused")));
  } finally {
    act(() => root.unmount());
  }
});
