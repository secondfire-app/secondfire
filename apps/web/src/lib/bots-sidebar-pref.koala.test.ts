import { afterEach, describe, expect, it, vi } from "vitest";
import { readBotsSidebarWidth, writeBotsSidebarWidth } from "./preferences/bots-sidebar-pref";

// Koala, comparison v4 point D: in the Mac app the traffic lights take room from the top of the
// list column, so a column nobody has dragged starts 10 wider there, and only there.
describe("the list column's first width in the Mac app", () => {
  const store = new Map<string, string>();
  const open = (platform?: string) => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    vi.stubGlobal("window", platform ? { rakazoDesktop: { platform } } : {});
  };
  afterEach(() => {
    store.clear();
    vi.unstubAllGlobals();
  });

  it("starts at 326 in the Mac app", () => {
    open("darwin");
    expect(readBotsSidebarWidth("first")).toBe(326);
  });

  it("stays at 316 in a browser and in the app on other systems", () => {
    open();
    expect(readBotsSidebarWidth("first")).toBe(316);
    open("win32");
    expect(readBotsSidebarWidth("first")).toBe(316);
  });

  it("keeps a width the person dragged the column to, on the Mac too", () => {
    open("darwin");
    writeBotsSidebarWidth("first", 300);
    expect(readBotsSidebarWidth("first")).toBe(300);
    store.set("rakazo:bots-sidebar-width:first", "NaN");
    expect(readBotsSidebarWidth("first")).toBe(326);
  });
});
