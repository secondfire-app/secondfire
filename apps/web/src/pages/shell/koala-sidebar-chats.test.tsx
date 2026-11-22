// @vitest-environment jsdom
import type { KoalaChatSummary } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KOALA_ROW_CHATS_SHOWN,
  KoalaRowChatsKey,
  KoalaRowChatsList,
  koalaRowChats,
  koalaToggleRow,
} from "./koala-sidebar-chats";

/**
 * Koala fork, chat che si aprono nella barra (21/11/2026), draft 2: the «N chat» key of a row
 * opens the list of the person's chats with the agent; with one chat there is no key.
 */
const context = vi.hoisted(() => ({ state: null as unknown }));
// The projects' «Sposta in un progetto» reads the space's projects; not in these tests.
vi.mock("../projects/koala-project-move", () => ({ useKoalaMoveToProject: () => undefined }));
vi.mock("./koala-chats-data", () => ({
  useKoalaChatsContext: () => context.state,
  koalaShareChatWhenOpen: () => undefined,
}));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  koalaToggleRow("bot:mario", false);
  koalaToggleRow("team:sito", false);
  vi.unstubAllGlobals();
});

const chat = (n: number, extra: Partial<KoalaChatSummary> = {}): KoalaChatSummary => ({
  threadId: `chat-${n}`,
  botId: "mario",
  ownerUserId: "M",
  ownerName: "Marta",
  title: `Chat inventata ${n}`,
  kind: "personal",
  isLegacy: false,
  owned: true,
  shared: false,
  oversight: false,
  readOnly: false,
  unread: false,
  version: 0,
  updatedAt: `2026-11-21T${String(10 + n).padStart(2, "0")}:00:00Z`,
  ...extra,
});

function state(chats: KoalaChatSummary[]) {
  const select = vi.fn();
  context.state = {
    threadId: undefined,
    list: { data: { chats, agents: [{ id: "mario", name: "Mario", canCreate: true }] } },
    select,
    refresh: vi.fn(),
    rpc: { koalaChats: { place: vi.fn() } },
  };
  return { select };
}

const render = async (node: ReactNode) => {
  await act(async () => root.render(node));
};
const key = () => host.querySelector<HTMLButtonElement>("[data-koala-chats-key]");
const items = () => [...host.querySelectorAll("[data-koala-chat-item]")];

describe("koalaRowChats", () => {
  it("keeps the person's own chats with the agent, pinned first, then the latest", () => {
    const list = koalaRowChats(
      [
        chat(1),
        chat(2, { pinnedAt: "2026-11-21T08:00:00Z" }),
        chat(3),
        chat(4, { archived: true }),
        chat(5, { sectionId: "clienti" }),
        chat(6, { owned: false, oversight: true }),
        chat(7, { kind: "primary" }),
        chat(8, { botId: "giulia" }),
        chat(9, { team: { id: "sito", name: "Sito web" } }),
      ],
      { botId: "mario" },
    );
    expect(list.map((entry) => entry.threadId)).toEqual(["chat-2", "chat-3", "chat-1"]);
  });

  // Barra dell'owner (22/11/2026): «In maestro shifu c'è solo una chat». The two chats another
  // person opened under the agent and shared with the owner were in no list of the sidebar.
  it("lists the chats other people shared with the person, with the person's own", () => {
    const list = koalaRowChats(
      [
        chat(1),
        chat(2, { owned: false, shared: true, ownerName: "Ugo" }),
        chat(3, { owned: false, shared: true, ownerName: "Ugo", archived: true }),
        chat(4, { owned: false, oversight: true }),
      ],
      { botId: "mario" },
    );
    expect(list.map((entry) => entry.threadId)).toEqual(["chat-2", "chat-1"]);
  });

  it("lists a team's chats by the team", () => {
    const list = koalaRowChats([chat(1), chat(2, { team: { id: "sito", name: "Sito web" } })], {
      teamId: "sito",
    });
    expect(list.map((entry) => entry.threadId)).toEqual(["chat-2"]);
  });
});

describe("the chats key", () => {
  it("is not there with a single chat", async () => {
    state([chat(1)]);
    await render(<KoalaRowChatsKey target={{ botId: "mario" }} name="Mario" />);
    expect(key()).toBeNull();
  });

  it("is a real key that opens and closes the list under the row", async () => {
    state([chat(1), chat(2), chat(3)]);
    await render(
      <>
        <KoalaRowChatsKey target={{ botId: "mario" }} name="Mario" unread />
        <KoalaRowChatsList target={{ botId: "mario" }} name="Mario" onNew={() => undefined} />
      </>,
    );
    expect(key()?.tagName).toBe("BUTTON");
    expect(key()?.textContent).toContain("3");
    expect(key()?.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector("[data-koala-chats-dot]")).not.toBeNull();
    expect(items()).toHaveLength(0);
    await act(async () => key()?.click());
    expect(key()?.getAttribute("aria-expanded")).toBe("true");
    expect(items().map((item) => item.textContent)).toEqual([
      expect.stringContaining("Chat inventata 3"),
      expect.stringContaining("Chat inventata 2"),
      expect.stringContaining("Chat inventata 1"),
    ]);
    expect(host.querySelector("[data-koala-chat-new]")?.textContent).toContain("Mario");
    await act(async () => key()?.click());
    expect(items()).toHaveLength(0);
  });

  it("shows five chats, then «Mostra altre N»", async () => {
    state(Array.from({ length: 8 }, (_, index) => chat(index + 1)));
    koalaToggleRow("bot:mario", true);
    await render(<KoalaRowChatsList target={{ botId: "mario" }} name="Mario" />);
    expect(items()).toHaveLength(KOALA_ROW_CHATS_SHOWN);
    const more = host.querySelector<HTMLButtonElement>("[data-koala-chat-more]");
    expect(more?.textContent).toContain("3");
    await act(async () => more?.click());
    expect(items()).toHaveLength(8);
    expect(host.querySelector("[data-koala-chat-more]")).toBeNull();
    // Without the right to open a new chat there is no «Nuova chat con».
    expect(host.querySelector("[data-koala-chat-new]")).toBeNull();
  });

  it("opens a chat with a tap and shows its unread number", async () => {
    const { select } = state([chat(1, { unread: true, unreadCount: 2 }), chat(2)]);
    koalaToggleRow("bot:mario", true);
    await render(<KoalaRowChatsList target={{ botId: "mario" }} name="Mario" />);
    const first = host.querySelector<HTMLButtonElement>('[data-koala-chat-item="chat-1"]')!;
    expect(
      first.querySelector('[data-koala-chat-item-count] [aria-hidden="true"]')?.textContent,
    ).toBe("2");
    await act(async () => first.click());
    expect(select).toHaveBeenCalledWith(expect.objectContaining({ threadId: "chat-1" }));
  });

  it("counts the chats shared with the person and says who opened them", async () => {
    state([
      chat(1),
      chat(2, { owned: false, shared: true, ownerName: "Ugo Collega", unread: true }),
      chat(3, { owned: false, shared: true, ownerName: "Ugo Collega" }),
    ]);
    await render(
      <>
        <KoalaRowChatsKey target={{ botId: "mario" }} name="Mario" />
        <KoalaRowChatsList target={{ botId: "mario" }} name="Mario" />
      </>,
    );
    expect(key()?.textContent).toContain("3");
    // An unread shared chat marks the key, even when the person's own chat is read.
    expect(host.querySelector("[data-koala-chats-dot]")).not.toBeNull();
    await act(async () => key()?.click());
    const who = (id: string) =>
      host.querySelector(`[data-koala-chat-item="${id}"] [data-koala-chat-who]`)?.textContent;
    expect(who("chat-3")).toBe("from Ugo Collega");
    expect(who("chat-2")).toBe("from Ugo Collega");
    expect(who("chat-1")).toBeUndefined();
  });

  it("works the same for a team's row", async () => {
    state([
      chat(1, { team: { id: "sito", name: "Sito web" } }),
      chat(2, { team: { id: "sito", name: "Sito web" } }),
    ]);
    await render(
      <>
        <KoalaRowChatsKey target={{ teamId: "sito" }} name="Sito web" />
        <KoalaRowChatsList target={{ teamId: "sito" }} name="Sito web" />
      </>,
    );
    await act(async () => key()?.click());
    expect(items()).toHaveLength(2);
  });
});

describe("the actions of a chat, with the sidebar's shared row actions", () => {
  const finger = (type: string, x: number, y = 10) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
    Object.defineProperty(event, "pointerType", { value: "touch" });
    Object.defineProperty(event, "pointerId", { value: 1 });
    return event;
  };
  const slide = async (row: Element, dx: number) => {
    await act(async () => row.dispatchEvent(finger("pointerdown", 200)));
    await act(async () => row.dispatchEvent(finger("pointermove", 200 + dx / 2)));
    await act(async () => row.dispatchEvent(finger("pointermove", 200 + dx)));
    await act(async () => row.dispatchEvent(finger("pointerup", 200 + dx)));
  };

  it("slides left to Archivia and Elimina, right to Fissa, and wires them to the chat", async () => {
    state([chat(1), chat(2)]);
    koalaToggleRow("bot:mario", true);
    await render(<KoalaRowChatsList target={{ botId: "mario" }} name="Mario" />);
    const row = host.querySelector("[data-koala-row-actions]")!;
    await slide(row, -60);
    const trailing = [...row.querySelectorAll<HTMLButtonElement>('[data-koala-swipe="trailing"]')];
    expect(trailing.map((button) => button.textContent)).toEqual(["Archive", "Delete"]);
    const place = (context.state as { rpc: { koalaChats: { place: ReturnType<typeof vi.fn> } } })
      .rpc.koalaChats.place;
    await act(async () => trailing[0]?.click());
    expect(place).toHaveBeenCalledWith({ threadId: "chat-2", archived: true });
    await slide(row, 50);
    const leading = row.querySelector<HTMLButtonElement>('[data-koala-swipe="leading"]');
    expect(leading?.textContent).toBe("Pin");
    await act(async () => leading?.click());
    expect(place).toHaveBeenCalledWith({ threadId: "chat-2", pinned: true });
  });

  it("asks again before deleting, with the chat's name", async () => {
    state([chat(1), chat(2, { canDelete: true })]);
    koalaToggleRow("bot:mario", true);
    await render(<KoalaRowChatsList target={{ botId: "mario" }} name="Mario" />);
    const row = host.querySelector("[data-koala-row-actions]")!;
    await slide(row, -60);
    const remove = [...row.querySelectorAll<HTMLButtonElement>('[data-koala-swipe="trailing"]')][1];
    await act(async () => remove?.click());
    expect(document.body.textContent).toContain("Delete «Chat inventata 2»?");
    expect(document.body.textContent).toContain("It cannot be undone");
  });
});
