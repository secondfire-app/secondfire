// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import type { KoalaChatSummary } from "@rakazo/contracts";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setKoalaModelDoor } from "./koala-chat-model-door";
import { KoalaChatEndKeys, KoalaChatNameMenu, koalaAgentChats } from "./koala-chat-top";

const context = vi.hoisted(() => ({ state: null as unknown }));
vi.mock("./koala-chats-data", () => ({ useKoalaChatsContext: () => context.state }));

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  context.state = null;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  setKoalaModelDoor(null);
  vi.unstubAllGlobals();
});

const chat = (over: Partial<KoalaChatSummary>): KoalaChatSummary => ({
  threadId: "t",
  botId: "legal",
  ownerUserId: "M",
  ownerName: "Marta",
  title: "Invented contract",
  kind: "personal",
  isLegacy: false,
  owned: true,
  shared: false,
  oversight: false,
  readOnly: false,
  unread: false,
  version: 0,
  updatedAt: "2026-11-16T10:00:00Z",
  ...over,
});
const mine = chat({ threadId: "mine" });
const activity = chat({ threadId: "activity", kind: "primary", owned: false, title: "" });
const theirs = chat({ threadId: "theirs", owned: false, ownerName: "Luca", title: "Shared one" });
const other = chat({ threadId: "other", botId: "sales" });
const rows = () =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((row) =>
    row.textContent?.trim(),
  );
const press = async (element: Element | null) => {
  expect(element).toBeTruthy();
  await act(async () => (element as HTMLElement).click());
};

describe("the chats of one agent", () => {
  it("lists the person's own chats, then the agent's activity, and the shared ones apart", () => {
    const watched = chat({ threadId: "watched", owned: false, oversight: true, ownerName: "Sara" });
    const { own, shared, supervised, count } = koalaAgentChats(
      [activity, theirs, watched, other, mine],
      "legal",
    );
    expect(own.map((item) => item.threadId)).toEqual(["mine", "activity"]);
    // A chat read in supervision is never «shared with me»: it has a group of its own.
    expect(shared.map((item) => item.threadId)).toEqual(["theirs"]);
    expect(supervised.map((item) => item.threadId)).toEqual(["watched"]);
    // Only the person's own chats are counted.
    expect(count).toBe(1);
  });
});

describe("the capsule with the agent's name", () => {
  const capsule = (onOpenPanel = vi.fn(), inGroup = false) => (
    <KoalaChatNameMenu
      inGroup={inGroup}
      bot={{ id: "legal", name: "Legale" }}
      onOpenPanel={onOpenPanel}
    >
      <button type="button" data-testid="capsule" aria-expanded={false} onClick={onOpenPanel}>
        Legale
      </button>
    </KoalaChatNameMenu>
  );
  it("keeps opening the panel in a group and before the chats are known", async () => {
    const panel = vi.fn();
    await act(async () => root.render(capsule(panel)));
    await press(host.querySelector('[data-testid="capsule"]'));
    expect(panel).toHaveBeenCalledOnce();
    expect(rows()).toEqual([]);
  });
  it("opens «New chat» first, the chats with a tick on the open one, then the panel", async () => {
    const panel = vi.fn();
    const create = vi.fn(async () => {});
    const select = vi.fn();
    // Comparison, point 2: every chat but the open one shows when it was last written in, as
    // the list does (the time today, «Yesterday», then the day); none carries a pencil.
    const now = new Date();
    const today = chat({ ...activity, updatedAt: now.toISOString() });
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const older = chat({ ...theirs, updatedAt: yesterday.toISOString() });
    context.state = {
      threadId: "mine",
      removed: false,
      create,
      select,
      list: {
        data: {
          agents: [{ id: "legal", name: "Legale", canCreate: true }],
          chats: [mine, today, older],
        },
      },
    };
    await act(async () => root.render(capsule(panel)));
    await press(host.querySelector('[data-testid="capsule"]'));
    // The capsule no longer opens the panel by itself: the panel is the menu's last row.
    expect(panel).not.toHaveBeenCalled();
    const day = (id: string) =>
      document.querySelector(`[data-koala-chat-choice="${id}"] time`)?.textContent;
    expect(day("theirs")).toBe("Yesterday");
    expect(day("activity")).toMatch(/\d{1,2}:\d{2}/);
    expect(day("mine")).toBeUndefined();
    expect(rows().map((row) => row?.replace(/(Yesterday|\d{1,2}:\d{2}( [AP]M)?)$/, ""))).toEqual([
      "New chat",
      "Invented contract",
      "Agent activity",
      "Shared one",
      "Agent panel",
    ]);
    expect(document.body.textContent).toContain("Chats with Legale");
    const open = document.querySelector('[data-koala-chat-choice="mine"]')!;
    expect(open.getAttribute("aria-current")).toBe("page");
    expect(open.querySelector("[data-koala-menu-tick]")).not.toBeNull();
    expect(document.querySelectorAll("[data-koala-menu-tick]")).toHaveLength(1);
    // The capsule says that its own menu is open.
    expect(host.querySelector('[data-testid="capsule"]')?.getAttribute("aria-expanded")).toBe(
      "true",
    );
    // Renaming is in the chat's own «…», not on the rows.
    expect(document.querySelector("[data-koala-chat-rename]")).toBeNull();
    await press(document.querySelector('[data-koala-chat-choice="activity"]'));
    expect(select).toHaveBeenCalledWith(today);
  });
  // Officina (23/11/2026): a chat Johnny follows is a table.
  it("in a table shows two koalas and the table's title, and opens who is at the table", async () => {
    const panel = vi.fn();
    const setSheet = vi.fn();
    const table = chat({
      threadId: "table",
      shared: true,
      table: true,
      title: "Problemi dell'app",
    });
    context.state = {
      threadId: "table",
      removed: false,
      chat: table,
      sheet: false,
      setSheet,
      list: { data: { agents: [{ id: "legal", name: "Legale", canCreate: true }], chats: [mine] } },
    };
    await act(async () => root.render(capsule(panel)));
    const button = host.querySelector('[data-testid="capsule"]')!;
    expect(button.querySelector("[data-koala-table-name]")?.textContent).toBe("Problemi dell'app");
    expect(button.querySelector("[data-koala-duo] [data-koala-duo-johnny]")).not.toBeNull();
    // Under the name, in the place of the role and of the «Condivisa» pill.
    expect(host.querySelector("[data-koala-table-with]")?.textContent).toBe("Legale and Johnny");
    expect(host.querySelector("[data-koala-chat-sharing]")).toBeNull();
    await press(button);
    expect(setSheet).toHaveBeenCalledWith(true);
    expect(panel).not.toHaveBeenCalled();
    expect(rows()).toEqual([]);
  });
  it("offers neither a new chat nor the panel for an agent the person lost", async () => {
    context.state = {
      threadId: "mine",
      removed: false,
      create: vi.fn(),
      select: vi.fn(),
      list: {
        data: { agents: [{ id: "legal", name: "Legale", canCreate: false }], chats: [mine] },
      },
    };
    await act(async () => root.render(capsule()));
    await press(host.querySelector('[data-testid="capsule"]'));
    expect(rows()).toEqual(["Invented contract"]);
  });
});

describe("the «…» key", () => {
  const keys = (onTogglePanel = vi.fn()) => (
    <KoalaChatEndKeys inGroup={false} panelOpen={false} onTogglePanel={onTogglePanel} />
  );
  it("opens the model choice through the door, with model and effort as values", async () => {
    const open = vi.fn();
    await act(async () => root.render(keys()));
    expect(host.querySelector('[data-testid="koala-chat-more"]')).toBeNull();
    await act(async () =>
      setKoalaModelDoor({ model: "Sonnet 4.6", effort: "Medium", connect: false, open }),
    );
    await press(host.querySelector('[data-testid="koala-chat-more"]'));
    expect(rows()).toEqual(["ModelSonnet 4.6", "Reasoning effortMedium"]);
    await press(document.querySelector('[data-koala-menu-action="model"]'));
    expect(open).toHaveBeenCalledOnce();
  });
  it("shares and renames only a personal chat, as the product allows today", async () => {
    const setSheet = vi.fn();
    context.state = {
      chat: mine,
      removed: false,
      setSheet,
      rpc: {},
      refresh: vi.fn(),
      list: { data: { multiPerson: true } },
    };
    await act(async () => root.render(keys()));
    await press(host.querySelector('[data-testid="koala-chat-more"]'));
    expect(rows()).toEqual(["Share this chat", "Rename chat"]);
    await press(document.querySelector('[data-koala-menu-action="share"]'));
    expect(setSheet).toHaveBeenCalledWith(true);
    // One person alone: nothing to share. The agent's activity: nothing to rename.
    context.state = {
      chat: mine,
      removed: false,
      setSheet,
      list: { data: { multiPerson: false } },
    };
    await act(async () => root.render(keys()));
    await press(host.querySelector('[data-testid="koala-chat-more"]'));
    expect(rows()).toEqual(["Rename chat"]);
    context.state = {
      chat: activity,
      removed: false,
      setSheet,
      list: { data: { multiPerson: true } },
    };
    await act(async () => root.render(keys()));
    expect(host.querySelector('[data-testid="koala-chat-more"]')).toBeNull();
  });
  it("keeps «New chat» one touch away, beside the capsule", async () => {
    const create = vi.fn(async () => {});
    context.state = {
      botId: "legal",
      chat: mine,
      removed: false,
      create,
      setSheet: vi.fn(),
      list: {
        data: { multiPerson: false, agents: [{ id: "legal", name: "Legale", canCreate: true }] },
      },
    };
    await act(async () => root.render(keys()));
    const key = host.querySelector<HTMLButtonElement>('[data-testid="koala-new-chat"]')!;
    expect(key.getAttribute("aria-label")).toBe("New chat");
    await press(key);
    expect(create).toHaveBeenCalledExactlyOnceWith("legal");
    // An agent the person lost, and a group, offer no new chat.
    context.state = {
      botId: "legal",
      chat: mine,
      removed: false,
      create,
      list: { data: { agents: [{ id: "legal", name: "Legale", canCreate: false }] } },
    };
    await act(async () => root.render(keys()));
    expect(host.querySelector('[data-testid="koala-new-chat"]')).toBeNull();
  });
  it("opens the choice while the models load or failed to load, so it can say so", async () => {
    // The door is published without a model: the row is there, without a value.
    const open = vi.fn();
    await act(async () => root.render(keys()));
    await act(async () => setKoalaModelDoor({ model: "", effort: null, connect: false, open }));
    await press(host.querySelector('[data-testid="koala-chat-more"]'));
    expect(rows()).toEqual(["Model"]);
    await press(document.querySelector('[data-koala-menu-action="model"]'));
    expect(open).toHaveBeenCalledOnce();
  });
  it("names the panel key after the group in a group", async () => {
    await act(async () =>
      root.render(<KoalaChatEndKeys inGroup panelOpen onTogglePanel={() => {}} />),
    );
    const panel = host.querySelector<HTMLElement>('[data-testid="koala-panel-key"]')!;
    expect(panel.getAttribute("aria-label")).toBe("Group settings");
    expect(panel.getAttribute("aria-expanded")).toBe("true");
  });
  it("keeps the panel one key away on a wide screen", async () => {
    const toggle = vi.fn();
    await act(async () => root.render(keys(toggle)));
    const panel = host.querySelector<HTMLElement>('[data-testid="koala-panel-key"]')!;
    expect(panel.getAttribute("aria-label")).toBe("Agent panel");
    expect(panel.getAttribute("aria-expanded")).toBe("false");
    await press(panel);
    expect(toggle).toHaveBeenCalledOnce();
  });
});
