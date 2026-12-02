// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import type { KoalaChatSummary } from "@rakazo/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpaceQueries } from "../../lib/query/query";
import { queryClient } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";

/**
 * Koala fork, «Officina» (23/11/2026): the chats Johnny follows are tables, shown in one place
 * only (their section at the top of the sidebar), with two koalas; a person is told once that
 * Johnny reads a table («Ho capito») before writing in it.
 */
const api = vi.hoisted(() => ({
  overview: undefined as unknown,
  table: undefined as unknown,
  acknowledge: undefined as unknown as (input: { threadId: string }) => Promise<unknown>,
}));
vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<object>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../lib/query/query", async (original) => ({
  ...(await original<typeof import("../../lib/query/query")>()),
  useSpaceQueries: () => ({
    koalaOfficina: {
      key: () => ["koalaOfficina"],
      overview: {
        key: () => ["koalaOfficina", "overview"],
        queryOptions: (options: object) => ({
          queryKey: ["koalaOfficina", "overview"],
          queryFn: async () => api.overview,
          ...options,
        }),
      },
      chat: {
        queryKey: ({ input }: { input: { threadId: string } }) => [
          "koalaOfficina",
          "chat",
          input.threadId,
        ],
        queryOptions: ({ input, ...options }: { input: { threadId: string } }) => ({
          queryKey: ["koalaOfficina", "chat", input.threadId],
          queryFn: async () => api.table,
          ...options,
        }),
      },
    },
  }),
}));
vi.mock("../../lib/query/space-rpc", () => ({
  useSpaceRpc: () => ({
    koalaOfficina: { acknowledge: (input: { threadId: string }) => api.acknowledge(input) },
  }),
}));
vi.mock("../../components/koala-access-ui", () => ({
  KoalaAccessDialog: (props: {
    title: ReactNode;
    children: ReactNode;
    footer?: ReactNode;
    error?: ReactNode;
    onClose: () => void;
  }) => (
    <div role="dialog">
      <h2>{props.title}</h2>
      {props.children}
      {props.error ? <p role="alert">{props.error}</p> : null}
      {props.footer}
      <button type="button" data-testid="close-sheet" onClick={props.onClose}>
        close
      </button>
    </div>
  ),
  KoalaAccessFooter: (props: { onSave: () => void; disabled?: boolean; label?: ReactNode }) => (
    <button type="button" data-testid="save" disabled={props.disabled} onClick={props.onSave}>
      {props.label}
    </button>
  ),
}));
vi.mock("./koala-chat-actions", async () => {
  const { createContext } = await import("react");
  return {
    KoalaChatPlacesContext: createContext({ sections: [], bots: [] }),
    KoalaChatItem: (props: { chat: KoalaChatSummary; who?: string; lead?: ReactNode }) => (
      <div data-testid="row" data-thread={props.chat.threadId}>
        {props.lead}
        <b>{props.chat.title}</b>
        <i>{props.who}</i>
      </div>
    ),
  };
});
vi.mock("./koala-menu", () => ({ useKoalaAgentRow: () => ({ avatar: () => 40 }) }));

const { KoalaChatPlacesContext } = await import("./koala-chat-actions");
const { KoalaChatsContext, koalaShownAsTable, useKoalaChats } = await import("./koala-chats-data");
const { KoalaOfficina } = await import("./koala-officina");
const { KoalaOfficinaGate } = await import("./koala-officina-gate");
const { KoalaDuo, koalaTableWith } = await import("./koala-officina-parts");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  api.overview = undefined;
  api.table = undefined;
  api.acknowledge = async () => ({ table: true, acknowledged: true });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  queryClient.clear();
  vi.unstubAllGlobals();
});
const settle = async () => {
  for (let turn = 0; turn < 4; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};
const press = async (element: Element | null) => {
  expect(element).toBeTruthy();
  await act(async () => (element as HTMLElement).click());
};
const chat = (over: Partial<KoalaChatSummary>): KoalaChatSummary => ({
  threadId: "t",
  botId: "mario",
  ownerUserId: "M",
  ownerName: "Marta",
  title: "Invented chat",
  kind: "personal",
  isLegacy: false,
  owned: true,
  shared: true,
  oversight: false,
  readOnly: false,
  unread: false,
  version: 0,
  updatedAt: "2026-11-23T10:00:00Z",
  ...over,
});
const plain = chat({ threadId: "plain", shared: false, title: "Preventivo inventato" });
const app = chat({
  threadId: "app",
  table: true,
  title: "Problemi dell'app",
  updatedAt: "2026-11-23T12:40:00Z",
});
const ideas = chat({
  threadId: "ideas",
  table: true,
  botId: "giulia",
  title: "Nuove idee",
  updatedAt: "2026-11-23T11:05:00Z",
});
const shelved = chat({ threadId: "shelved", table: true, archived: true, title: "Vecchio tavolo" });

describe("the list of chats", () => {
  it("keeps the tables apart, once, for every reader of the list", async () => {
    const option = (key: string, queryFn: () => Promise<unknown>) => ({
      queryOptions: (options: object) => ({ queryKey: ["koalaChats", key], queryFn, ...options }),
    });
    const queries = {
      koalaChats: {
        key: () => ["koalaChats"],
        list: option("list", async () => ({ chats: [plain, app, ideas, shelved], agents: [] })),
        sharing: option("sharing", async () => null),
        guestNotices: option("guestNotices", async () => []),
        traces: option("traces", async () => null),
      },
    } as unknown as SpaceQueries;
    let seen: ReturnType<typeof useKoalaChats> | undefined;
    function Probe() {
      seen = useKoalaChats({
        rpc: {} as RpcClient,
        queries,
        enabled: true,
        threadId: "app",
        onSelect: () => undefined,
        onExit: () => undefined,
        onRevoked: () => undefined,
      });
      return null;
    }
    await act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <Probe />
        </QueryClientProvider>,
      ),
    );
    await settle();
    // An agent's chats, their count, «Condivise con me», the pinned ones: all read this list.
    expect(seen?.list.data?.chats.map((row) => row.threadId)).toEqual(["plain", "shelved"]);
    expect(seen?.tables.map((row) => row.threadId)).toEqual(["app", "ideas"]);
    // The open chat is still known when it is a table.
    expect(seen?.chat?.threadId).toBe("app");
    expect(seen?.list.isSuccess).toBe(true);
  });
  it("leaves an archived table in the archive, with the other chats", () => {
    expect([plain, app, shelved].map(koalaShownAsTable)).toEqual([false, true, false]);
  });
});

describe("the two koalas of a table", () => {
  it("draws the agent's koala and Johnny's small one, with the draft's measures", async () => {
    await act(async () =>
      root.render(
        <>
          <KoalaDuo bot={{ id: "mario" }} size={40} />
          <KoalaDuo bot={{ id: "mario" }} size={30} />
        </>,
      ),
    );
    const [wide, narrow] = [...host.querySelectorAll<HTMLElement>("[data-koala-duo]")];
    expect(wide?.getAttribute("data-koala-duo")).toBe("wide");
    expect(wide?.style.width).toBe("40px");
    expect(wide?.querySelector<HTMLElement>("[data-koala-duo-johnny]")?.style.width).toBe("26px");
    // In the capsule the pair is narrower than tall koalas side by side would be.
    expect(narrow?.getAttribute("data-koala-duo")).toBe("narrow");
    expect(narrow?.style.width).toBe("36px");
    expect(wide?.getAttribute("aria-hidden")).toBe("true");
  });
  it("names the two a person writes to", () => {
    expect(koalaTableWith("Mario")).toBe("Mario and Johnny");
  });
});

const places = {
  sections: [],
  bots: [
    { id: "giulia", name: "Giulia", koalaRole: "Designer", color: "", avatarSet: undefined },
    { id: "mario", name: "Mario", koalaRole: " Coordinatore ", color: "", avatarSet: undefined },
  ],
};
const agents = [
  { id: "giulia", name: "Giulia", canCreate: true },
  { id: "mario", name: "Mario", canCreate: true },
  { id: "lost", name: "Perso", canCreate: false },
];
function section(state: object) {
  return (
    <QueryClientProvider client={queryClient}>
      <KoalaChatsContext.Provider value={state as never}>
        <KoalaChatPlacesContext.Provider value={places as never}>
          <KoalaOfficina />
        </KoalaChatPlacesContext.Provider>
      </KoalaChatsContext.Provider>
    </QueryClientProvider>
  );
}
const people = [
  { id: "ada", name: "Ada Inventata", johnny: false },
  { id: "j", name: "Johnny", johnny: true },
];

describe("the section at the top of the sidebar", () => {
  it("is not there where Johnny is not, nor for a person with no table who can make none", async () => {
    const state = { enabled: true, tables: [], list: { data: { agents } } };
    api.overview = { enabled: false, tables: [], canCreate: false, people: [] };
    await act(async () => root.render(section(state)));
    await settle();
    expect(host.textContent).toBe("");
    queryClient.clear();
    api.overview = { enabled: true, tables: [], canCreate: false, people: [] };
    await act(async () => root.render(section({ ...state })));
    await settle();
    expect(host.textContent).toBe("");
  });
  it("invites who can make a table to make the first", async () => {
    api.overview = { enabled: true, tables: [], canCreate: true, people };
    await act(async () =>
      root.render(section({ enabled: true, tables: [], list: { data: { agents } } })),
    );
    await settle();
    expect(host.querySelector("h2")?.textContent).toBe("Officina");
    expect(host.querySelector("[data-koala-officina-empty]")?.textContent).toBe(
      "No tables yet. Create the first one.",
    );
    await press(host.querySelector("[data-koala-officina-empty]"));
    expect(host.querySelector('[role="dialog"] h2')?.textContent).toBe("New table");
  });
  it("lists the tables, the latest first, each with two koalas and its last message", async () => {
    api.overview = {
      enabled: true,
      canCreate: false,
      people: [],
      tables: [
        { threadId: "ideas", text: "Due proposte", by: "", at: null, acknowledged: true },
        { threadId: "app", text: "la prova è pronta", by: "Johnny", at: null, acknowledged: true },
      ],
    };
    await act(async () =>
      root.render(section({ enabled: true, tables: [ideas, app], list: { data: { agents } } })),
    );
    await settle();
    const rows = [...host.querySelectorAll('[data-testid="row"]')];
    expect(rows.map((row) => row.getAttribute("data-thread"))).toEqual(["app", "ideas"]);
    expect(rows.map((row) => row.querySelector("i")?.textContent)).toEqual([
      "Johnny: la prova è pronta",
      "Due proposte",
    ]);
    expect(rows.every((row) => row.querySelector("[data-koala-duo-johnny]"))).toBe(true);
    // Who can make no table sees the tables and no «+».
    expect(host.querySelector("[data-koala-officina-new]")).toBeNull();
    expect(host.querySelector("[data-koala-officina-empty]")).toBeNull();
  });
  it("makes a new table: the coordinator to begin with, Johnny always there and following", async () => {
    api.overview = { enabled: true, tables: [], canCreate: true, people };
    const create = vi.fn(async () => ({ threadId: "new", botId: "giulia" }));
    const refresh = vi.fn(async () => undefined);
    const onSelect = vi.fn();
    const state = {
      enabled: true,
      tables: [app],
      list: { data: { agents } },
      rpc: { koalaOfficina: { create } },
      refresh,
      onSelect,
    };
    await act(async () => root.render(section(state)));
    await settle();
    await press(host.querySelector("[data-koala-officina-new]"));
    const agent = host.querySelector<HTMLSelectElement>('[data-testid="koala-officina-agent"]')!;
    // Only the agents the person can open a chat with; the coordinator is chosen.
    expect([...agent.options].map((option) => option.value)).toEqual(["giulia", "mario"]);
    expect(agent.value).toBe("mario");
    const johnny = host.querySelector("[data-koala-officina-johnny]");
    expect(johnny?.textContent).toContain("Johnny");
    expect(johnny?.textContent).toContain("Always at the table");
    expect(johnny?.querySelector("input")).toBeNull();
    // Johnny's own account is not offered a second time among the people.
    const boxes = [...host.querySelectorAll<HTMLInputElement>('fieldset input[type="checkbox"]')];
    expect(boxes).toHaveLength(1);
    const follows = host.querySelector("[data-koala-officina-follows] [role='switch']");
    expect(follows?.getAttribute("aria-checked")).toBe("true");
    expect(
      follows?.hasAttribute("disabled") || follows?.getAttribute("aria-disabled"),
    ).toBeTruthy();
    expect(host.textContent).toContain(
      "In this table Johnny reads every message and answers even without being named.",
    );
    // No title, no table.
    const save = host.querySelector<HTMLButtonElement>('[data-testid="save"]')!;
    expect(save.disabled).toBe(true);
    const title = host.querySelector<HTMLInputElement>('[data-testid="koala-officina-title"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        title,
        "  Fatture inventate ",
      );
      title.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      agent.value = "giulia";
      agent.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await press(boxes[0]!);
    await press(host.querySelector('[data-testid="save"]'));
    await settle();
    expect(create).toHaveBeenCalledWith({
      title: "Fatture inventate",
      botId: "giulia",
      people: ["ada"],
    });
    expect(refresh).toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith("giulia", "new");
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });
  it("says why a table was not made, and stays open", async () => {
    api.overview = { enabled: true, tables: [], canCreate: true, people };
    const create = vi.fn(async () => {
      throw new Error("Choose only people who can use this agent");
    });
    const state = {
      enabled: true,
      tables: [],
      list: { data: { agents } },
      rpc: { koalaOfficina: { create } },
      refresh: vi.fn(),
      onSelect: vi.fn(),
    };
    await act(async () => root.render(section(state)));
    await settle();
    await press(host.querySelector("[data-koala-officina-new]"));
    const title = host.querySelector<HTMLInputElement>('[data-testid="koala-officina-title"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(title, "X");
      title.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press(host.querySelector('[data-testid="save"]'));
    await settle();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "Choose only people who can use this agent.",
    );
    expect(state.onSelect).not.toHaveBeenCalled();
  });
});

describe("«Ho capito»", () => {
  const gate = (threadId = "app") => (
    <QueryClientProvider client={queryClient}>
      <div data-koala-chat-composer="">
        <textarea data-testid="field" />
        <KoalaOfficinaGate threadId={threadId} />
      </div>
    </QueryClientProvider>
  );
  const sheet = () => host.querySelector('[role="dialog"]');
  it("asks nothing of who has been told, nor in a chat that is not a table", async () => {
    api.table = { table: true, acknowledged: true };
    await act(async () => root.render(gate()));
    await settle();
    expect(sheet()).toBeNull();
    queryClient.clear();
    api.table = { table: false, acknowledged: false };
    await act(async () => root.render(gate("other")));
    await settle();
    expect(sheet()).toBeNull();
  });
  it("tells the person once, and keeps the confirmation on the server", async () => {
    api.table = { table: true, acknowledged: false };
    const acknowledge = vi.fn(async () => ({ table: true, acknowledged: true }));
    api.acknowledge = acknowledge;
    await act(async () => root.render(gate()));
    await settle();
    expect(sheet()?.textContent).toContain(
      "In this table Johnny reads every message and answers even without being named.",
    );
    await press(host.querySelector('[data-testid="koala-officina-understood"]'));
    await settle();
    expect(acknowledge).toHaveBeenCalledWith({ threadId: "app" });
    expect(sheet()).toBeNull();
    // The field is the person's again.
    const field = host.querySelector<HTMLTextAreaElement>('[data-testid="field"]')!;
    await act(async () => field.focus());
    expect(document.activeElement).toBe(field);
    expect(sheet()).toBeNull();
  });
  it("lets the person read without confirming, and comes back when they go to write", async () => {
    api.table = { table: true, acknowledged: false };
    await act(async () => root.render(gate()));
    await settle();
    await press(host.querySelector('[data-testid="close-sheet"]'));
    expect(sheet()).toBeNull();
    const field = host.querySelector<HTMLTextAreaElement>('[data-testid="field"]')!;
    await act(async () => field.focus());
    expect(document.activeElement).not.toBe(field);
    expect(sheet()).not.toBeNull();
  });
  it("says so when the confirmation could not be saved, and keeps asking", async () => {
    api.table = { table: true, acknowledged: false };
    api.acknowledge = async () => {
      throw new Error("offline");
    };
    await act(async () => root.render(gate()));
    await settle();
    await press(host.querySelector('[data-testid="koala-officina-understood"]'));
    await settle();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not save. Try again.");
    expect(sheet()).not.toBeNull();
  });
});
