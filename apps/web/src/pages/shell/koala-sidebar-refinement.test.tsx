// @vitest-environment jsdom
import type { KoalaChatSummary } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KoalaChatPlacesContext } from "./koala-chat-actions";
import { KoalaPinnedChats, KoalaSectionChats, KoalaSharedChats } from "./koala-chat-shelves";
import { KoalaArchiveRow, KoalaChatsArchiveSections } from "./koala-chats-archive";
import { koalaSectionHeading } from "./koala-look";

/**
 * Koala fork, rifinitura della barra (21/11/2026): headings that say only the section, one
 * «Archivio», and pinned or moved chats drawn like an agent's row.
 */
const context = vi.hoisted(() => ({ state: null as unknown }));
vi.mock("./koala-chats-data", () => ({
  useKoalaChatsContext: () => context.state,
  koalaShareChatWhenOpen: () => undefined,
}));
vi.mock("../projects/koala-project-move", () => ({ useKoalaMoveToProject: () => undefined }));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({
    data: {
      chats: [
        {
          threadId: "gone",
          botId: "giulia",
          title: "Font del sito",
          team: null,
          deletedAt: "2026-11-21T10:00:00Z",
          deletedByName: "Marta",
          purgeAt: new Date(Date.now() + 29.5 * 86_400_000).toISOString(),
        },
      ],
    },
    refetch: vi.fn(),
  }),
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
  updatedAt: "2026-11-21T10:00:00Z",
  ...extra,
});
const places = {
  sections: [{ id: "clienti", name: "Clienti" }],
  bots: [
    { id: "mario", name: "Mario", koalaRole: "Coordinatore", color: "#FF781C" },
    { id: "giulia", name: "Giulia", koalaRole: "Designer", color: "#A87CFF" },
  ],
};
function state(chats: KoalaChatSummary[]) {
  const place = vi.fn();
  const select = vi.fn();
  context.state = {
    threadId: undefined,
    list: { data: { chats, agents: [] }, dataUpdatedAt: 1 },
    select,
    refresh: vi.fn(),
    rpc: { koalaChats: { place, restore: vi.fn(async () => ({ ok: true })) } },
  };
  return { place, select };
}
const render = async (node: ReactNode) => {
  await act(async () =>
    root.render(
      <KoalaChatPlacesContext.Provider value={places}>{node}</KoalaChatPlacesContext.Provider>,
    ),
  );
};

describe("koalaSectionHeading", () => {
  const group = {
    key: "space:s1:unassigned",
    title: "Prova nome e ruolo",
    subtitle: "Non assegnato",
    sectionId: null as string | null,
    spaceId: "s1",
    showLock: true,
  };

  it("says only the section in the open space, and «Agenti» where there is none", () => {
    expect(koalaSectionHeading(group, "s1", "Agenti")).toMatchObject({
      title: "Agenti",
      subtitle: undefined,
      showLock: false,
    });
    expect(
      koalaSectionHeading(
        { ...group, key: "space:s1:section:c", subtitle: "Clienti (prova)", sectionId: "c" },
        "s1",
        "Agenti",
      ),
    ).toMatchObject({ title: "Clienti (prova)", subtitle: undefined });
  });

  it("keeps the name of another space, which tells it apart", () => {
    expect(koalaSectionHeading({ ...group, spaceId: "s2" }, "s1", "Agenti")).toMatchObject({
      title: "Prova nome e ruolo",
      subtitle: "Non assegnato",
    });
  });
});

describe("pinned and moved chats", () => {
  it("are drawn like an agent's row: koala, title with time, with whom", async () => {
    state([chat(1, { pinnedAt: "2026-11-21T11:00:00Z" }), chat(2, { sectionId: "clienti" })]);
    await render(
      <>
        <KoalaPinnedChats />
        <KoalaSectionChats sectionId="clienti" />
      </>,
    );
    const rows = [...host.querySelectorAll("[data-koala-chat-item-placed]")];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.querySelector("svg, img, [data-koala-face]")).not.toBeNull();
      expect(
        row.querySelector("[data-koala-chat-item-first] [data-koala-chat-item-time]"),
      ).not.toBeNull();
      expect(row.querySelector("[data-koala-chat-who]")?.textContent).toBe("Mario");
    }
  });
});

// Barra dell'owner (22/11/2026): a chat someone shared with the person stays at the top of the
// sidebar until the person opens it.
describe("chats shared with the person, not opened yet", () => {
  it("lead the sidebar with who shared them and with which agent", async () => {
    const { select } = state([
      chat(1),
      chat(2, { owned: false, shared: true, ownerName: "Ugo Collega", unread: true }),
      chat(3, { owned: false, shared: true, ownerName: "Ugo Collega", unread: false }),
      chat(4, { owned: false, oversight: true, unread: true }),
      chat(5, {
        owned: false,
        shared: true,
        ownerName: "Ugo Collega",
        unread: true,
        archived: true,
      }),
      chat(6, { owned: true, shared: true, unread: true }),
    ]);
    await render(<KoalaSharedChats />);
    const section = host.querySelector("[data-koala-shared-chats]")!;
    expect(section.querySelector("h2")?.textContent).toBe("Shared with me");
    const rows = [...section.querySelectorAll<HTMLButtonElement>("[data-koala-chat-item]")];
    expect(rows.map((row) => row.dataset.koalaChatItem)).toEqual(["chat-2"]);
    expect(rows[0]?.querySelector("[data-koala-chat-who]")?.textContent).toBe(
      "Ugo Collega, with Mario",
    );
    expect(rows[0]?.querySelector("[data-koala-unread-dot]")).not.toBeNull();
    await act(async () => rows[0]?.click());
    expect(select).toHaveBeenCalledWith(expect.objectContaining({ threadId: "chat-2" }));
  });

  it("are not there when every shared chat has been opened", async () => {
    state([chat(1), chat(2, { owned: false, shared: true, unread: false })]);
    await render(<KoalaSharedChats />);
    expect(host.querySelector("[data-koala-shared-chats]")).toBeNull();
  });
});

describe("«Archivio»", () => {
  it("is one row at the bottom of the sidebar", async () => {
    const open = vi.fn();
    await render(<KoalaArchiveRow onOpen={open} />);
    const row = host.querySelector<HTMLButtonElement>("[data-koala-archive-row]")!;
    await act(async () => row.click());
    expect(open).toHaveBeenCalled();
  });

  it("lists archived and recently deleted chats, each with its restore", async () => {
    const { place } = state([chat(3, { archived: true })]);
    await render(<KoalaChatsArchiveSections />);
    const archived = host.querySelector('[data-koala-archive-list="chats"]')!;
    expect(archived.textContent).toContain("Chat inventata 3");
    expect(archived.textContent).toContain("Mario");
    await act(async () => archived.querySelector("button")!.click());
    expect(place).toHaveBeenCalledWith({ threadId: "chat-3", archived: false });
    const deleted = host.querySelector('[data-koala-archive-list="deleted-chats"]')!;
    expect(deleted.textContent).toContain("Font del sito");
    expect(deleted.textContent).toContain("Giulia");
    expect(deleted.textContent).toMatch(/30 days/);
  });
});
