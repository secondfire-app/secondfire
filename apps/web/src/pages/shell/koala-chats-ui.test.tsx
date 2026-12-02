// @vitest-environment jsdom
import type { KoalaChatSharing, KoalaChatSummary } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RpcClient } from "../../lib/query/rpc";
import { KoalaChatSharingPill } from "./koala-chat-top";
import { KoalaChatSharingSheet } from "./koala-chats-sharing";
import {
  KoalaChatHeading,
  KoalaChatRemoved,
  KoalaChatRow,
  KoalaChatsDialogs,
  KoalaChatsEmptyAgents,
  KoalaChatsRows,
  KoalaChatTimelineLines,
  KoalaChatTranscriptNotice,
  KoalaChatWritingNotice,
  koalaGreetingName,
} from "./koala-chats-ui";

const context = vi.hoisted(() => ({ state: null as unknown }));
// Koala fork, «Johnny segue questa chat» (22/11/2026): the switch has its own test.
vi.mock("./koala-johnny-follow", () => ({
  KoalaJohnnyFollowSwitch: () => null,
}));
vi.mock("./koala-chats-data", () => ({ useKoalaChatsContext: () => context.state }));

vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<typeof import("@lingui/react/macro")>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  context.state = null;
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
const chat: KoalaChatSummary = {
  threadId: "private",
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
};
const view: KoalaChatSharing = {
  chat,
  recipients: [],
  candidates: [
    { kind: "user", id: "L", name: "Luca", people: 1, eligible: true, leftAt: null },
    { kind: "user", id: "H", name: "Hidden", people: 1, eligible: false, leftAt: null },
  ],
  departed: [],
  multiPerson: true,
  privacy: { policy: "nobody", readers: [] },
  agents: [],
  agentChoices: [],
  teams: [],
  teamChoices: [],
  access: {
    level: "full",
    reason: "owner",
    sources: [],
    boundaries: {
      mode: "act",
      email: true,
      files: true,
      computer: true,
      instructions: true,
      memory: true,
      activity: true,
    },
  },
};
async function click(text: string) {
  const button = [...document.body.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === text,
  );
  expect(button).toBeTruthy();
  await act(async () => button!.click());
}

describe("chat list and sharing", () => {
  it("notifies the chat opener of the suspended guest and asks before sharing earlier tool replies", async () => {
    const reinviteGuest = vi
      .fn()
      .mockResolvedValueOnce({ saved: false, provenance: "recorded", warningToken: "attesa" })
      .mockResolvedValueOnce({ saved: true });
    const refresh = vi.fn();
    context.state = {
      list: { data: { agents: [] } },
      guestNotices: {
        data: [
          {
            threadId: "storia",
            userId: "ospite",
            name: "Anna",
            title: "Piano",
            createdAt: chat.updatedAt,
          },
        ],
      },
      rpc: { koalaChats: { reinviteGuest } },
      refresh,
    };
    await act(async () => root.render(<KoalaChatsDialogs />));
    expect(host.textContent).toContain("L’accesso di Anna a «Piano» è sospeso");
    expect(host.textContent).toContain("Potrà leggere anche la cronologia");
    await click("Reinvita per nome");
    expect(reinviteGuest).toHaveBeenNthCalledWith(1, {
      threadId: "storia",
      userId: "ospite",
      warningToken: undefined,
    });
    expect(host.textContent).toContain("strumenti a cui l’ospite non ha accesso");
    expect(refresh).not.toHaveBeenCalled();
    await click("Conferma l’invito");
    expect(reinviteGuest).toHaveBeenNthCalledWith(2, {
      threadId: "storia",
      userId: "ospite",
      warningToken: "attesa",
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("independent review: keeps migrated activity outside personal sharing and rename commands", async () => {
    const primary = {
      ...chat,
      kind: "primary" as const,
      isLegacy: true,
      shared: true,
      owned: false,
    };
    context.state = { chat: primary, list: { data: { multiPerson: true } }, setSheet: vi.fn() };
    await act(async () =>
      root.render(
        <>
          <KoalaChatRow chat={primary} selected={false} onSelect={() => {}} onRename={() => {}} />
          <KoalaChatHeading />
          <KoalaChatTranscriptNotice />
        </>,
      ),
    );
    expect(host.textContent).toContain("Agent activity");
    expect(host.textContent).not.toContain("Invented contract");
    expect(host.querySelector('[aria-label="Who can read this chat"]')).toBeNull();
    expect(host.querySelector('[aria-label^="Rename"]')).toBeNull();
    expect(host.textContent).toContain("People with full access");
  });

  it("uses the four row signs without a lock on a private owned chat", async () => {
    const render = async (value: KoalaChatSummary) =>
      act(async () =>
        root.render(
          <KoalaChatRow chat={value} selected={false} onSelect={() => {}} onRename={() => {}} />,
        ),
      );
    await render(chat);
    expect(host.querySelector("svg.lucide-lock")).toBeNull();
    expect(host.querySelector("[data-chat-owner]")).toBeNull();
    expect(host.querySelector("[data-chat-shared]")).toBeNull();
    await render({ ...chat, shared: true });
    expect(host.querySelector("[data-chat-shared]")).not.toBeNull();
    await render({ ...chat, owned: false });
    expect(host.querySelector("[data-chat-owner]")?.textContent).toBe("M");
    await render({ ...chat, unread: true });
    expect(host.querySelector("[data-chat-unread]")).not.toBeNull();
    expect(host.querySelector("time")).toBeNull();
  });
  it("keeps edits local, disables hidden recipients, and asks before sharing risky history", async () => {
    const setSharing = vi.fn(async (_input: unknown) => ({
      saved: false,
      version: 0,
      warnings: [{ feature: "email", responses: 2 }],
      warningToken: "warning",
    }));
    await act(async () =>
      root.render(
        <KoalaChatSharingSheet
          view={view}
          agentName="Legal"
          api={{ setSharing } as unknown as RpcClient["koalaChats"]}
          onClose={() => {}}
          onSaved={async () => {}}
          onLeft={() => {}}
        />,
      ),
    );
    expect(
      [...document.body.querySelectorAll("button")].find((button) => button.textContent === "Save")
        ?.disabled,
    ).toBe(true);
    await click("Add teams or people");
    expect(document.body.textContent).toContain("Hidden");
    expect(document.body.querySelectorAll('input[type="checkbox"]:enabled')).toHaveLength(1);
    expect(document.body.querySelectorAll('input[type="checkbox"]:disabled')).toHaveLength(1);
    await act(async () =>
      document.body.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
    );
    expect(setSharing).not.toHaveBeenCalled();
    await click("Done");
    await click("Save");
    expect(document.body.textContent).toContain(
      "This chat contains answers made with things others do not have",
    );
    expect(document.body.textContent).toContain("2");
    await click("Share anyway");
    expect(setSharing.mock.calls.at(-1)?.[0]).toMatchObject({
      warningToken: "warning",
      recipients: [{ kind: "user", id: "L" }],
    });
  });
  it("shows unrecorded older answers without claiming restricted features or zero answers", async () => {
    const selected = { ...view, recipients: [], candidates: view.candidates };
    const setSharing = vi.fn(async () => ({
      saved: false,
      version: 0,
      warnings: [],
      provenance: "unrecorded",
      warningToken: "legacy",
    }));
    await act(async () =>
      root.render(
        <KoalaChatSharingSheet
          view={selected}
          agentName="Legal"
          api={{ setSharing } as unknown as RpcClient["koalaChats"]}
          onClose={() => {}}
          onSaved={async () => {}}
          onLeft={() => {}}
        />,
      ),
    );
    await click("Add teams or people");
    await act(async () =>
      document.body.querySelector<HTMLInputElement>('input[type="checkbox"]:enabled')!.click(),
    );
    await click("Done");
    await click("Save");
    expect(document.body.textContent).toContain("was not recorded");
    expect(document.body.textContent).not.toContain("0 answers");
    expect(document.body.textContent).not.toContain("things others do not have");
  });
  it("lets recipients leave only after a confirmation and never offers sharing edits", async () => {
    const leave = vi.fn(async () => ({ ok: true })),
      onLeft = vi.fn();
    await act(async () =>
      root.render(
        <KoalaChatSharingSheet
          view={{ ...view, chat: { ...chat, owned: false, shared: true } }}
          agentName="Legal"
          api={{ leave } as unknown as RpcClient["koalaChats"]}
          onClose={() => {}}
          onSaved={async () => {}}
          onLeft={onLeft}
        />,
      ),
    );
    expect(document.body.textContent).not.toContain("Add teams or people");
    await click("Leave this chat");
    expect(leave).not.toHaveBeenCalled();
    await click("Leave");
    expect(leave).toHaveBeenCalledWith({ threadId: "private" });
    expect(onLeft).toHaveBeenCalled();
  });
  it("hides sharing for one person and shows the private and shared pills otherwise", async () => {
    for (const [multiPerson, shared] of [
      [false, false],
      [true, false],
      [true, true],
    ]) {
      context.state = {
        chat: { ...chat, shared },
        list: { data: { multiPerson } },
        setSheet: vi.fn(),
      };
      // The pill stays fixed under the capsule with the agent's name, not in the scrolling
      // history: who writes always sees whether the chat is shared.
      await act(async () => root.render(<KoalaChatSharingPill />));
      const pill = host.querySelector<HTMLButtonElement>("button[data-koala-chat-sharing]");
      expect(Boolean(pill)).toBe(multiPerson);
      if (!pill) continue;
      expect(pill.textContent).toBe(shared ? "Shared" : "Private");
      expect(pill.getAttribute("data-koala-chat-sharing")).toBe(shared ? "shared" : "private");
      await act(async () => pill.click());
      expect(
        (context.state as { setSheet: ReturnType<typeof vi.fn> }).setSheet,
      ).toHaveBeenCalledWith(true);
      await act(async () => root.render(<KoalaChatHeading />));
      expect(host.querySelector("button")).toBeNull();
    }
  });
  it("keeps retained chats read-only and removes the new-chat action", async () => {
    context.state = {
      botId: "legal",
      chat: { ...chat, readOnly: true },
      list: {
        data: {
          agents: [{ id: "legal", name: "Legal", canCreate: false }],
          chats: [chat],
          company: { managers: ["Owner"] },
        },
      },
    };
    await act(async () =>
      root.render(
        <>
          <KoalaChatsRows botId="legal" />
          <KoalaChatWritingNotice />
        </>,
      ),
    );
    expect(host.textContent).not.toContain("New chat");
    expect(host.querySelector('[role="status"]')?.textContent).toContain(
      "This chat remains yours to read",
    );
    context.state = { removed: true, onExit: vi.fn() };
    await act(async () => root.render(<KoalaChatRemoved />));
    expect(host.textContent).toContain("You can no longer see this chat");
  });
  it("graphic review: names an untitled chat by the day it was opened and never calls it «New chat»", async () => {
    // Updated two days after it was opened: the name keeps the first day.
    const untitled = {
      ...chat,
      title: "",
      createdAt: "2026-11-08T10:00:00Z",
      updatedAt: "2026-11-10T10:00:00Z",
    };
    context.state = { chat: untitled, list: { data: { multiPerson: false } }, setSheet: vi.fn() };
    await act(async () =>
      root.render(
        <>
          <KoalaChatRow chat={untitled} selected onSelect={() => {}} onRename={() => {}} />
          <KoalaChatHeading />
        </>,
      ),
    );
    const row = host.querySelector("[data-koala-chat-row]")!;
    expect(row.querySelector("span.truncate")?.textContent).toBe("Chat, November 8");
    // The name is the day: the day is not repeated on the right.
    expect(row.querySelector("time")).toBeNull();
    expect(row.hasAttribute("data-koala-chosen")).toBe(true);
    expect(host.querySelector("[data-koala-chat-title]")?.textContent).toContain(
      "Chat, November 8",
    );
    expect(host.querySelector('[aria-label="Rename Chat, November 8"]')).not.toBeNull();
    expect(host.textContent).not.toContain("New chat");
    // A chat with a title keeps its date on the right; an older server sends no opening day.
    await act(async () =>
      root.render(
        <>
          <KoalaChatRow chat={chat} selected={false} onSelect={() => {}} onRename={() => {}} />
          <KoalaChatRow
            chat={{ ...chat, threadId: "old", title: "", updatedAt: "2026-11-10T10:00:00Z" }}
            selected={false}
            onSelect={() => {}}
            onRename={() => {}}
          />
        </>,
      ),
    );
    const rows = [...host.querySelectorAll("[data-koala-chat-row]")];
    expect(rows[0]!.querySelector("time")).not.toBeNull();
    expect(rows[0]!.hasAttribute("data-koala-chosen")).toBe(false);
    expect(rows[1]!.querySelector("span.truncate")?.textContent).toBe("Chat, November 10");
  });
  it("graphic review: a new chat greets with the agent's koala, the first name and one question", async () => {
    const bot = { id: "legal", name: "Legale", color: "#2A92FE", avatarSet: "organic" } as never;
    // The koala checks the reduced-motion setting.
    window.matchMedia = vi.fn(
      () =>
        ({
          matches: false,
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList,
    );
    context.state = {
      chat,
      list: { data: { multiPerson: false, privacy: { policy: "owner", readers: [] } } },
    };
    await act(async () =>
      root.render(
        <KoalaChatTranscriptNotice
          empty
          greeting={{ bot, person: { name: "Marta Bianchi", email: "marta@example.test" } }}
        />,
      ),
    );
    const greeting = host.querySelector("[data-koala-empty-chat]")!;
    // The definitive koala greets in its own «saluta» state (koala-face.tsx's interface).
    expect(greeting.querySelector(".koala-greeting-koala")?.getAttribute("data-stato")).toBe(
      "saluta",
    );
    expect(greeting.querySelector(".koala-greeting-title")?.textContent).toBe("Hi Marta");
    expect(greeting.querySelector(".koala-greeting-question")?.textContent).toBe(
      "What do you ask Legale?",
    );
    // Who can read the chat is still written.
    expect(greeting.textContent).toContain("The owner can also read it.");
    await act(async () =>
      root.render(<KoalaChatTranscriptNotice empty greeting={{ bot, person: null }} />),
    );
    expect(host.querySelector(".koala-greeting-title")?.textContent).toBe(
      "What do you ask Legale?",
    );
    expect(host.querySelector(".koala-greeting-question")).toBeNull();
    // A name that is the e-mail address, its first part or a code is not a name to greet with.
    for (const name of [
      "marta.bianchi@example.test",
      "marta.bianchi",
      "3f2b8c1e-9a4d-4c6b-8e1f-2a7d5b9c0e13",
    ])
      expect(koalaGreetingName({ name, email: "marta.bianchi@example.test" })).toBeUndefined();
    expect(koalaGreetingName({ name: "Marta", email: "m@example.test" })).toBe("Marta");
  });
  it("graphic review: an empty agent-activity chat is an empty page; with messages it is a line", async () => {
    const primary = { ...chat, kind: "primary" as const, owned: false };
    context.state = { chat: primary, list: { data: { multiPerson: true } } };
    await act(async () => root.render(<KoalaChatTranscriptNotice empty />));
    const page = host.querySelector("[data-koala-empty-page]")!;
    expect(page.querySelector(".koala-empty-title")?.textContent).toBe("Agent activity");
    expect(page.getAttribute("role")).toBe("status");
    await act(async () => root.render(<KoalaChatTranscriptNotice />));
    expect(host.querySelector("[data-koala-empty-page]")).toBeNull();
    expect(host.textContent).toContain("can read agent activity");
  });
  it("hides cached chat details and writing advice immediately after revocation", async () => {
    context.state = {
      chat: { ...chat, shared: true },
      removed: true,
      onExit: vi.fn(),
      list: {
        data: {
          agents: [{ id: "legal", name: "Cached agent" }],
          company: { managers: ["Owner"] },
        },
      },
      sharing: { data: { access: { ...view.access, level: "limited" } } },
    };
    await act(async () =>
      root.render(
        <>
          <KoalaChatHeading />
          <KoalaChatWritingNotice />
          <KoalaChatRemoved />
        </>,
      ),
    );
    expect(host.textContent).toContain("You can no longer see this chat");
    expect(host.textContent).not.toContain("Cached agent");
    expect(host.textContent).not.toContain(chat.title);
    expect(host.textContent).not.toContain("You write to");
  });
  it("explains empty chats, no agents and owner-only private-reading traces", async () => {
    const state = {
      chat,
      list: {
        data: { multiPerson: true, privacy: { policy: "owner" }, company: { managers: ["Owner"] } },
      },
      traces: {
        data: {
          changes: [],
          reads: [
            {
              readerUserId: "T",
              readerName: "Owner",
              readerRole: "owner",
              firstOpenedAt: "2026-11-16T10:00:00Z",
            },
          ],
        },
      },
    };
    context.state = state;
    await act(async () =>
      root.render(
        <>
          <KoalaChatTranscriptNotice empty />
          <KoalaChatsEmptyAgents companyName="Invented company" />
          <KoalaChatTimelineLines />
        </>,
      ),
    );
    expect(host.textContent).toContain("It is private: you open it and you read it");
    expect(host.textContent).toContain("No agents yet");
    expect(host.textContent).toContain("opened this chat");
    context.state = { ...state, chat: { ...chat, owned: false } };
    await act(async () => root.render(<KoalaChatTimelineLines />));
    expect(host.textContent).toBe("");
  });
});

// Koala fork, agenti nella chat (21/11/2026): «se clicco su condivisa non posso aggiungere agenti».
describe("agents in the Share sheet", () => {
  const withAgents = {
    ...view,
    agents: [{ id: "grafica", name: "Grafica" }],
    agentChoices: [{ id: "archivio", name: "Archivio" }],
  };
  // A row shows the agent's initial beside its name.
  const press = async (text: string) => {
    const button = [...document.body.querySelectorAll("button")].find((row) =>
      row.textContent?.includes(text),
    );
    expect(button, text).toBeTruthy();
    await act(async () => button!.click());
  };
  function render(
    sheet: KoalaChatSharing,
    api: Partial<RpcClient["koalaChats"]>,
    onSaved = vi.fn(async () => {}),
  ) {
    return act(async () =>
      root.render(
        <KoalaChatSharingSheet
          view={sheet}
          agentName="Legal"
          api={api as unknown as RpcClient["koalaChats"]}
          onClose={() => {}}
          onSaved={onSaved}
          onLeft={() => {}}
        />,
      ),
    );
  }

  it("lists the chat's agent and the added ones, and lets the owner add and remove them at once", async () => {
    const addAgent = vi.fn(async () => ({ added: true, name: "Archivio" }));
    const removeAgent = vi.fn(async () => ({ removed: true }));
    const onSaved = vi.fn(async () => {});
    await render(withAgents, { addAgent, removeAgent }, onSaved);
    const section = document.body.querySelector("[data-koala-chat-agents]")!;
    expect(section.textContent).toContain("Legal");
    expect(section.textContent).toContain("This chat's agent");
    expect(section.textContent).toContain("Grafica");
    await press("Add an agent");
    await press("Archivio");
    expect(addAgent).toHaveBeenCalledWith({ threadId: "private", botId: "archivio" });
    expect(onSaved).toHaveBeenCalledOnce();
    const remove = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove Grafica from this chat"]',
    )!;
    await act(async () => remove.click());
    expect(removeAgent).toHaveBeenCalledWith({ threadId: "private", botId: "grafica" });
  });

  it("says who cannot use the agent when the server refuses it", async () => {
    const addAgent = vi.fn(async () => {
      throw Object.assign(new Error("refused"), { data: { names: ["Ada"] } });
    });
    await render(withAgents, { addAgent });
    await press("Add an agent");
    await press("Archivio");
    expect(document.body.textContent).toContain(
      "Archivio was not added: Ada can read this chat but cannot use Archivio.",
    );
  });

  it("shows a recipient the agents without any way to change them", async () => {
    await render({ ...withAgents, chat: { ...chat, owned: false } }, {});
    const section = document.body.querySelector("[data-koala-chat-agents]")!;
    expect(section.textContent).toContain("Grafica");
    expect(section.textContent).not.toContain("Add an agent");
    expect(section.querySelector("button")).toBeNull();
  });
});
