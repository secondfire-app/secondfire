// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { ShellAwaySummary } from "./ShellAwaySummary";

const state = vi.hoisted(() => ({
  mobile: false,
  rows: [] as unknown[],
  query: vi.fn(),
  acknowledge: vi.fn(async () => ({ rows: [] })),
}));
vi.mock("@rakazo/ui-web", () => ({
  useSidebar: () => ({ state: "collapsed", isMobile: state.mobile }),
}));
vi.mock("../../lib/query/space-rpc", () => ({ useSpaceRpc: () => "bound-rpc" }));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => "scoped-queries",
  useQueryUserId: () => "alice",
}));
vi.mock("./use-away-summary", () => ({
  useAwaySummary: (...args: unknown[]) => {
    state.query(...args);
    return { summary: { rows: state.rows }, acknowledge: state.acknowledge };
  },
}));
vi.mock("./AwaySummaryPage", () => ({
  awaySummaryChatPath: () => "/app/agent?m=reply",
  AwaySummaryCard: ({ mini, onOpen }: { mini: boolean; onOpen: () => void }) => (
    <button type="button" data-mini={mini} onClick={onOpen}>
      card
    </button>
  ),
  AwaySummaryPage: ({
    onBack,
    onAcknowledge,
    onOpen,
  }: {
    onBack: () => void;
    onAcknowledge: () => Promise<void>;
    onOpen: () => void;
  }) => (
    <>
      <button type="button" onClick={onBack}>
        back
      </button>
      <button type="button" onClick={() => void onAcknowledge()}>
        ack
      </button>
      <button type="button" onClick={onOpen}>
        row
      </button>
    </>
  ),
}));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const cleanups: Array<() => void> = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0)) await act(clean);
  state.mobile = false;
  vi.clearAllMocks();
});
async function render(card: boolean, path = "/app/away") {
  const container = document.createElement("div");
  const root = createRoot(container);
  const navigate = vi.fn();
  const setMobileSidebarOpen = vi.fn();
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <ShellAwaySummary
          card={card}
          navigate={navigate}
          botId="agent"
          groupId="group"
          setMobileSidebarOpen={setMobileSidebarOpen}
        />
      </MemoryRouter>,
    ),
  );
  cleanups.push(() => root.unmount());
  return { container, navigate, setMobileSidebarOpen };
}
it("opens the summary from the collapsed card and closes the phone drawer", async () => {
  const { container, navigate, setMobileSidebarOpen } = await render(true, "/app/agent");
  expect(container.querySelector("button")?.dataset.mini).toBe("true");
  await act(async () => container.querySelector("button")!.click());
  expect(setMobileSidebarOpen).toHaveBeenCalledWith(false);
  expect(navigate).toHaveBeenCalledWith("/app/away");
  expect(state.query).toHaveBeenCalledWith("bound-rpc", "scoped-queries", true, false);
});
it("keeps the previous group route and mobile back behavior outside Shell", async () => {
  state.mobile = true;
  const { container, navigate, setMobileSidebarOpen } = await render(false);
  const buttons = container.querySelectorAll("button");
  await act(async () => buttons[0]!.click());
  expect(navigate).toHaveBeenLastCalledWith("/app/g/group");
  expect(setMobileSidebarOpen).toHaveBeenCalledWith(true);
  await act(async () => buttons[1]!.click());
  expect(state.acknowledge).toHaveBeenCalledOnce();
  expect(navigate).toHaveBeenLastCalledWith("/app/g/group");
  await act(async () => buttons[2]!.click());
  expect(navigate).toHaveBeenLastCalledWith("/app/agent?m=reply");
  expect(state.query).toHaveBeenCalledWith("bound-rpc", "scoped-queries", true, true);
});
it("does not mount the page or its polling outside the away route", async () => {
  const { container } = await render(false, "/app/agent");
  expect(container.textContent).toBe("");
  expect(state.query).not.toHaveBeenCalled();
});
