// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Panel } from "../../lib/right-panel-state";
import { useRightPanel } from "./use-right-panel";

let root: ReturnType<typeof createRoot>;
let panel: ReturnType<typeof useRightPanel>;

function Harness() {
  panel = useRightPanel({ searchParams: new URLSearchParams(), setSearchParams: () => {} });
  return null;
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Harness />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("opens a bot's panel on routines before any tab has been chosen", async () => {
  expect(panel.lastBotTab).toBe("routines");
  await act(async () => panel.setPanel(panel.lastBotTab));
  expect(panel.panel).toBe("routines");
});

it.each(["computer", "routines", "pages", "checks", "settings"] as const)(
  "reopens the last %s tab after closing the panel",
  async (tab) => {
    await act(async () => panel.setPanel(tab));
    await act(async () => panel.setPanel(null));
    expect(panel.lastBotTab).toBe(tab);
    await act(async () => panel.setPanel(panel.lastBotTab));
    expect(panel.panel).toBe(tab);
  },
);

it("keeps the last restored bot tab while visiting other panel types", async () => {
  // Restores and deep links also set state directly, bypassing setPanel.
  await act(async () => panel.setPanelState("checks"));
  for (const next of ["routine", "group-settings", "create-group", "import-agent", null]) {
    await act(async () => panel.setPanel(next as Panel));
  }
  expect(panel.lastBotTab).toBe("checks");
  await act(async () => panel.setPanel(panel.lastBotTab));
  expect(panel.panel).toBe("checks");
});
