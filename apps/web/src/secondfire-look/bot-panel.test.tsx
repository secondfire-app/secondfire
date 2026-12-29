// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useSearchParams } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { rightPanelStorageKey, writeRightPanelState } from "../pages/shell/right-panel-state";
import { useRightPanel, useRightPanelRestore } from "../pages/shell/use-right-panel";
import { botPanelPath } from "./bot-panel";
import { setNewLookShown } from "./look-shown";

it("waits for the right bot, opens its requested panel ahead of a saved routine and consumes the request", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const key = rightPanelStorageKey("user", "office", "bot", "quotes");
  writeRightPanelState(key, "routine", "saved");
  const root = createRoot(document.createElement("div"));
  const path = `${botPanelPath("quotes", "computers")}&keep=1`;
  let current!: ReturnType<typeof useRightPanel>;
  let query = "";
  function Chat({ id }: { id?: string }) {
    const [searchParams, setSearchParams] = useSearchParams();
    query = searchParams.toString();
    current = useRightPanel({ searchParams, setSearchParams });
    useRightPanelRestore({
      rightPanel: current,
      userId: "user",
      spaceId: "office",
      inGroup: false,
      panelTarget: id,
      activeId: id,
      routines: [],
      routinesBotId: null,
      searchParams,
      editingRoutineId: undefined,
      restoreRoutine: () => {},
      leaveRoutine: () => {},
    });
    return null;
  }
  function visit(id?: string) {
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Chat id={id} />
        </MemoryRouter>,
      ),
    );
  }
  try {
    setNewLookShown(true);
    visit("orders");
    expect(current.panel).toBeNull();
    expect(query).toBe("computers=quotes&keep=1");
    visit("quotes");
    expect(current.panel).toBe("settings");
    expect(query).toBe("keep=1");
    act(() => current.setPanel(null));
    expect(current.panel).toBeNull();
  } finally {
    act(() => root.unmount());
    localStorage.removeItem(key);
    localStorage.removeItem(rightPanelStorageKey("user", "office", "bot", "orders"));
    setNewLookShown(false);
    vi.unstubAllGlobals();
  }
});
