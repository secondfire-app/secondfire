// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import type { KoalaChatSummary } from "@rakazo/contracts";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KoalaCardBack,
  KoalaCardName,
  KoalaCardRows,
  koalaCardComputerState,
  koalaCardState,
} from "./koala-card";
import { koalaOpenCardHome, useKoalaCardHome } from "./koala-card-home";
import { setKoalaModelDoor } from "./koala-chat-model-door";

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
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

describe("the agent's card", () => {
  it("goes back from an inner view to the card's home", async () => {
    const back = vi.fn();
    await act(async () => root.render(<KoalaCardBack onBack={back} />));
    const key = host.querySelector<HTMLButtonElement>("[data-koala-card-back]")!;
    expect(key.getAttribute("aria-label")).toBe("Back");
    await act(async () => key.click());
    expect(back).toHaveBeenCalledOnce();
  });
  it("shows the name, the role when there is one, and «Edit»", async () => {
    const edit = vi.fn();
    await act(async () =>
      root.render(
        <KoalaCardName name={<b>Legale</b>} duty="  Contratti e scadenze " onEdit={edit} />,
      ),
    );
    expect(host.querySelector("[data-koala-card-role]")?.textContent).toBe("Contratti e scadenze");
    await act(async () => host.querySelector<HTMLButtonElement>("[data-koala-card-pill]")!.click());
    expect(edit).toHaveBeenCalledOnce();
    await act(async () =>
      root.render(<KoalaCardName name={<b>Legale</b>} duty="" onEdit={edit} />),
    );
    expect(host.querySelector("[data-koala-card-role]")).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// The card's rows: every value comes from data the product already holds, and only what the
// person may see is counted.
// ---------------------------------------------------------------------------------------------
const rowsContext = vi.hoisted(() => ({
  chats: null as unknown,
  access: null as unknown,
  memoryOn: true,
  sheets: [] as Array<{ agentName: string; path: string }>,
  list: vi.fn(),
  navigate: vi.fn(),
}));
vi.mock("./koala-chats-data", () => ({ useKoalaChatsContext: () => rowsContext.chats }));
vi.mock("../../components/koala-access-row", () => ({
  useKoalaAccessRow: () => rowsContext.access,
}));
vi.mock("../../lib/bootstrap", () => ({
  getMemorySheetsEnabled: () => rowsContext.memoryOn,
  subscribeLabs: () => () => {},
}));
// A space's client is one object for the life of the space, as useSpaceRpc gives it.
const stableRpc = {
  memorySheets: { list: (...args: unknown[]) => rowsContext.list(...args) },
};
vi.mock("../../lib/query/space-rpc", () => ({ useSpaceRpc: () => stableRpc }));
vi.mock("react-router-dom", () => ({ useNavigate: () => rowsContext.navigate }));

const chat = (over: Partial<KoalaChatSummary>): KoalaChatSummary => ({
  threadId: "t",
  botId: "legal",
  ownerUserId: "M",
  ownerName: "Marta",
  title: "Invented",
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
const Fake = (_: Record<string, unknown>) => null;
const rows = () =>
  [...host.querySelectorAll<HTMLElement>("[data-koala-card-row]")].map((row) => [
    row.getAttribute("data-koala-card-row"),
    row.querySelector("[data-koala-card-row-value]")?.textContent ?? null,
  ]);
const card = (over: Partial<Parameters<typeof KoalaCardRows>[0]> = {}) => (
  <KoalaCardRows
    bot={{ id: "legal", name: "Legale" }}
    computer={<Fake computer={{ state: "stopped" }} />}
    routinesActive={0}
    checksLabel="Controlli"
    notify
    onNotify={() => {}}
    onView={() => {}}
    model={{ label: "Space default", open: () => {} }}
    onLeave={() => {}}
    onRole={async () => {}}
    {...over}
  />
);

describe("the card's rows", () => {
  beforeEach(() => {
    rowsContext.chats = {
      threadId: "mine",
      select: vi.fn(),
      create: vi.fn(),
      list: {
        data: {
          agents: [{ id: "legal", name: "Legale", canCreate: true }],
          chats: [
            chat({ threadId: "mine" }),
            chat({ threadId: "mine-too" }),
            chat({ threadId: "theirs", owned: false, ownerName: "Luca" }),
            chat({ threadId: "supervised", owned: false, oversight: true, ownerName: "Sara" }),
            chat({ threadId: "activity", kind: "primary", owned: false, title: "" }),
            chat({ threadId: "sales", botId: "sales" }),
          ],
        },
      },
    };
    rowsContext.access = null;
    rowsContext.memoryOn = true;
    rowsContext.list = vi.fn(async () => ({
      skipped: 0,
      sheets: [
        { agentName: "Legale", path: "legale/a.md" },
        { agentName: "Legale", path: "legale/b.md" },
        { agentName: "Vendite", path: "vendite/c.md" },
      ],
    }));
    rowsContext.navigate = vi.fn();
    setKoalaModelDoor(null);
  });

  it("leaves name and role out for someone who cannot change the agent (21/11/2026)", async () => {
    await act(async () => root.render(card({ onRole: undefined })));
    const names = rows().map(([row]) => row);
    expect(names).not.toContain("name");
    expect(names).not.toContain("role");
  });

  it("counts only the person's own chats, and asks Memoria nothing of its own", async () => {
    await act(async () => root.render(card()));
    expect(rows()).toEqual([
      // Koala fork, nome e ruolo (draft 4): for who may change the agent, the name heads the
      // card and the role row offers «Add»; no team here.
      ["name", "Legale"],
      ["role", "Add"],
      ["chats", "2"],
      ["activity", null],
      ["memory", null],
      ["computer", "Asleep"],
      ["routines", "None"],
      ["pages", null],
      ["checks", null],
      ["model", "Space default"],
      ["notify", null],
    ]);
    expect(rowsContext.list).not.toHaveBeenCalled();
    await act(async () =>
      host.querySelector<HTMLElement>('[data-koala-card-row="memory"]')!.click(),
    );
    expect(rowsContext.navigate).toHaveBeenCalledWith("/app/memory");
  });

  it("puts a chat read in supervision in a group of its own, never under «Shared with me»", async () => {
    await act(async () => root.render(card()));
    await act(async () =>
      host.querySelector<HTMLElement>('[data-koala-card-row="chats"]')!.click(),
    );
    const supervised = document.querySelector("[data-koala-chats-supervised]");
    expect(supervised?.textContent).toContain("Under supervision");
    expect(supervised?.textContent).toContain("Sara's chat");
    const choices = (group: Element | null | undefined) =>
      [...(group?.querySelectorAll("[data-koala-chat-choice]") ?? [])].map((row) =>
        row.getAttribute("data-koala-chat-choice"),
      );
    expect(choices(supervised)).toEqual(["supervised"]);
    const shared = [...document.querySelectorAll('[role="group"]')].find((group) =>
      group.textContent?.includes("Shared with me"),
    );
    expect(choices(shared)).toEqual(["theirs"]);
  });

  it("asks nothing of Memoria where it is off, and draws no row there", async () => {
    rowsContext.memoryOn = false;
    await act(async () => root.render(card()));
    expect(rowsContext.list).not.toHaveBeenCalled();
    expect(host.querySelector('[data-koala-card-row="memory"]')).toBeNull();
  });

  it("shows «Who can use it» only where it is offered today, with its value", async () => {
    const open = vi.fn();
    rowsContext.access = { open, value: "Everyone in the company" };
    await act(async () => root.render(card()));
    const row = host.querySelector<HTMLElement>('[data-koala-card-row="access"]')!;
    expect(row.querySelector("[data-koala-card-row-value]")?.textContent).toBe(
      "Everyone in the company",
    );
    await act(async () => row.click());
    expect(open).toHaveBeenCalledOnce();
  });

  it("counts the active routines, and has no row where the panel has no routines", async () => {
    await act(async () => root.render(card({ routinesActive: 2 })));
    expect(rows().find(([row]) => row === "routines")).toEqual(["routines", "2 active"]);
    await act(async () => root.render(card({ routinesActive: undefined, computer: null })));
    expect(host.querySelector('[data-koala-card-row="routines"]')).toBeNull();
    expect(host.querySelector('[data-koala-card-row="computer"]')).toBeNull();
  });

  it("shows the agent's model, not the open chat's; only who may change it opens it", async () => {
    const open = vi.fn();
    await act(async () => root.render(card({ model: { label: "Sonnet 4.6", open } })));
    const chatDoor = vi.fn();
    await act(async () =>
      setKoalaModelDoor({ model: "Opus 4.8", effort: "High", connect: false, open: chatDoor }),
    );
    expect(rows().find(([row]) => row === "model")).toEqual(["model", "Sonnet 4.6"]);
    await act(async () =>
      host.querySelector<HTMLElement>('[data-koala-card-row="model"]')!.click(),
    );
    expect(open).toHaveBeenCalledOnce();
    expect(chatDoor).not.toHaveBeenCalled();
    await act(async () => root.render(card({ model: { label: "Sonnet 4.6" } })));
    const value = host.querySelector<HTMLElement>('[data-koala-card-row="model"]')!;
    expect(value.tagName).toBe("DIV");
    expect(value.querySelector("[data-koala-card-row-arrow]")).toBeNull();
  });

  it("switches the notifications the product already has", async () => {
    const onNotify = vi.fn();
    await act(async () => root.render(card({ onNotify })));
    await act(async () =>
      host.querySelector<HTMLElement>('[data-koala-card-row="notify"] [role="switch"]')!.click(),
    );
    expect(onNotify).toHaveBeenCalledWith(false, expect.anything());
  });

  it("opens the views the original's panel already has", async () => {
    const onView = vi.fn();
    await act(async () => root.render(card({ onView })));
    for (const view of ["computer", "routines", "pages", "checks"]) {
      await act(async () =>
        host.querySelector<HTMLElement>(`[data-koala-card-row="${view}"]`)!.click(),
      );
    }
    expect(onView.mock.calls.map(([view]) => view)).toEqual([
      "computer",
      "routines",
      "pages",
      "checks",
    ]);
  });
});

describe("the card's state and its computer", () => {
  it("reads the computer's state from the block the panel already receives", () => {
    const state = (props: Record<string, unknown>) => koalaCardComputerState(<Fake {...props} />);
    expect(state({ computer: { state: "running" } })).toBe("awake");
    expect(state({ computer: { state: "booting" } })).toBe("starting");
    expect(state({ computer: { state: "stopped" }, booting: true })).toBe("starting");
    expect(state({ computer: { state: "error" } })).toBe("error");
    expect(state({ computer: { state: "suspended" } })).toBe("asleep");
    expect(state({ computer: null })).toBe("asleep");
    // The person's own machine has no state of the agent's computer to show.
    expect(state({ computer: { state: "running", runsOnUserMachine: true } })).toBeNull();
    expect(koalaCardComputerState(null)).toBeNull();
    // What the card does not recognise, it does not name: no «Asleep» by default.
    expect(state({ computerStatus: { state: "running" } })).toBeNull();
    expect(state({ computer: { state: "hibernating" } })).toBeNull();
  });
  it("names the agent's state from the state the product knows", () => {
    expect(koalaCardState("running", "Asleep")).toEqual({ label: "Working…", busy: true });
    expect(koalaCardState("waiting_takeover", "Asleep")).toEqual({
      label: "Needs you",
      busy: true,
    });
    expect(koalaCardState("idle", "Asleep")).toEqual({ label: "Asleep", busy: false });
  });
});

describe("the card's home", () => {
  function Panel({
    view,
    onViewChange,
  }: {
    view: string;
    onViewChange: (view: "settings") => void;
  }) {
    useKoalaCardHome(view, onViewChange);
    return null;
  }
  it("opens at its home from its own keys, and keeps the view another way in names", async () => {
    const change = vi.fn();
    await act(async () => root.render(<Panel view="computer" onViewChange={change} />));
    expect(change).not.toHaveBeenCalled();
    await act(async () => koalaOpenCardHome());
    expect(change).toHaveBeenCalledExactlyOnceWith("settings");
    await act(async () => root.render(<Panel view="pages" onViewChange={change} />));
    expect(change).toHaveBeenCalledOnce();
  });
});
