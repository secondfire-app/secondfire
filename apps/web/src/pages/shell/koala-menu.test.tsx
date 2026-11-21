// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { i18n } from "@lingui/core";
import type { KoalaChatSummary } from "@rakazo/contracts";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KoalaChatCount, KoalaCompanyCapsule, koalaCloseListOnOpenRow } from "./koala-menu";

const context = vi.hoisted(() => ({
  state: null as unknown,
  organizations: [] as Array<{ id: string; name: string }>,
}));
vi.mock("./koala-chats-data", () => ({ useKoalaChatsContext: () => context.state }));
vi.mock("../../lib/spaces/organizations", () => ({
  useOrganizations: () => ({ organizations: context.organizations, activeOrganizationId: "o1" }),
}));

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  context.state = null;
  context.organizations = [];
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

const chat = (over: Partial<KoalaChatSummary>): KoalaChatSummary => ({
  threadId: "t",
  botId: "legal",
  ownerUserId: "M",
  ownerName: "Marta",
  title: "",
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
const older = chat({ threadId: "older", updatedAt: "2026-11-12T09:00:00Z" });
const newer = chat({ threadId: "newer chat", updatedAt: "2026-11-17T16:00:00Z" });
const activity = chat({ threadId: "activity", kind: "primary", updatedAt: "2026-11-17T18:00:00Z" });

const shared = chat({ threadId: "shared", owned: false, ownerName: "Luca" });
const supervised = chat({
  threadId: "supervised",
  owned: false,
  oversight: true,
  ownerName: "Sara",
});

describe("a tap on an agent", () => {
  it("opens the agent's own address, never a chat chosen here", () => {
    // Opening a colleague's chat records a reading in the person's name. The roster therefore
    // sends the agent's address alone and the server chooses the person's own chat.
    const roster = readFileSync(
      path.resolve(
        process.cwd().replace(/[\\/]apps[\\/]web$/, ""),
        "apps/web/src/pages/shell/sidebar/sidebar-roster.tsx",
      ),
      "utf8",
    );
    expect(roster).toContain(
      'item.kind === "bot" ? `/app/${item.chat.id}` : `/app/g/${item.chat.id}`',
    );
    expect(roster).not.toContain("?chat=");
    expect(roster).not.toContain("koalaRow.path");
  });
  it("closes the list on a phone when the row is the open agent's", () => {
    host.innerHTML =
      '<button data-koala-row="agent" aria-current="page"><span id="open">Legale</span></button>' +
      '<button data-koala-row="agent"><span id="other">Vendite</span></button>';
    const close = vi.fn();
    koalaCloseListOnOpenRow(host.querySelector("#other"), close);
    expect(close).not.toHaveBeenCalled();
    koalaCloseListOnOpenRow(host.querySelector("#open"), close);
    expect(close).toHaveBeenCalledOnce();
  });
});

describe("«2 chat» on a row", () => {
  it("counts only the person's own chats with the agent", async () => {
    // A chat a colleague shared, and one read as a supervisor, are not the person's chats.
    context.state = { list: { data: { chats: [older, shared, supervised, activity] } } };
    await act(async () => root.render(<KoalaChatCount botId="legal" />));
    expect(host.textContent).toBe("");
    context.state = { list: { data: { chats: [older, newer, shared, supervised, activity] } } };
    await act(async () => root.render(<KoalaChatCount botId="legal" />));
    expect(host.querySelector("[data-koala-chat-count]")?.textContent).toBe("2 chats");
  });

  it("leaves out the chats of a team the agent leads, which stand under the team", async () => {
    // Case ba494642 (21/11/2026): the row said «9 chat», its «All chats» listed 6; the other 3
    // were the team's, whose chats carry the leader as their agent.
    const team = { id: "team-1", name: "Sito web" };
    const teamChats = ["a", "b", "c"].map((id) => chat({ threadId: `team ${id}`, team }));
    context.state = { list: { data: { chats: [older, ...teamChats] } } };
    await act(async () => root.render(<KoalaChatCount botId="legal" />));
    expect(host.textContent).toBe("");
    context.state = { list: { data: { chats: [older, newer, ...teamChats] } } };
    await act(async () => root.render(<KoalaChatCount botId="legal" />));
    expect(host.querySelector("[data-koala-chat-count]")?.textContent).toBe("2 chats");
  });
});

describe("the capsule at the top of the list", () => {
  it("names the company and opens the account menu from its own key", async () => {
    context.organizations = [{ id: "o1", name: "Officine Rossi" }];
    const account = document.createElement("button");
    account.setAttribute("data-koala-menu-key", "account");
    const opened = vi.fn();
    account.addEventListener("click", opened);
    document.body.append(account);
    await act(async () => root.render(<KoalaCompanyCapsule />));
    const capsule = host.querySelector<HTMLButtonElement>("[data-koala-company]")!;
    expect(capsule.textContent).toBe("Officine Rossi");
    expect(capsule.getAttribute("aria-label")).toBe("Account and settings of Officine Rossi");
    await act(async () => capsule.click());
    expect(opened).toHaveBeenCalledOnce();
    account.remove();
  });
  it("shows «Agents» for a company still called by the original's default name", async () => {
    context.organizations = [{ id: "o1", name: "Personal" }];
    await act(async () => root.render(<KoalaCompanyCapsule />));
    expect(host.querySelector("[data-koala-name]")?.textContent).toBe("Agents");
  });
  it("falls back to the product's name before the company is known", async () => {
    await act(async () => root.render(<KoalaCompanyCapsule />));
    expect(host.querySelector("[data-koala-name]")?.textContent).toBe("Koala Manager");
  });
});

describe("the visible key of an agent's menu", () => {
  it("opens the row's own menu, as a right click on the row does", async () => {
    const { KoalaRowMenuKey } = await import("./koala-menu");
    await act(async () =>
      root.render(
        <div>
          <button type="button" data-koala-row="agent">
            Legale
          </button>
          <KoalaRowMenuKey name="Legale" />
        </div>,
      ),
    );
    const opened = vi.fn();
    host.querySelector("[data-koala-row]")!.addEventListener("contextmenu", opened);
    const key = host.querySelector<HTMLButtonElement>("[data-koala-row-key]")!;
    expect(key.getAttribute("aria-label")).toBe("Actions for Legale");
    await act(async () => key.click());
    expect(opened).toHaveBeenCalledOnce();
  });
});
