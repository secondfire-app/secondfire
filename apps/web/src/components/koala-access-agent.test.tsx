// @vitest-environment jsdom
import type { KoalaAccessAgent, KoalaAccessCompany } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KoalaAccessAgentView } from "./koala-access-agent";
import type { KoalaAccessClient } from "./koala-access-data";

vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<typeof import("@lingui/react/macro")>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
const boundaries = {
  mode: "respond" as const,
  email: false,
  files: false,
  computer: false,
  instructions: false,
  memory: false,
  activity: true,
};
const company: KoalaAccessCompany = {
  me: {
    role: "owner",
    shared: true,
    ledTeamIds: [],
    canManageAgents: true,
    canManageTeams: true,
    canAppointCompanyAdmins: true,
    canManagePrivacy: true,
  },
  teams: [
    { id: "sales", name: "Sales", leaderUserId: null, memberIds: ["member"] },
    { id: "warehouse", name: "Warehouse", leaderUserId: null, memberIds: ["member"] },
  ],
  people: [
    {
      userId: "member",
      name: "Jack",
      email: "jack@example.test",
      role: "member",
      teamIds: ["sales", "warehouse"],
      ledTeamIds: [],
    },
  ],
  boundaries: [{ id: "consult", name: "Consultation", boundaries, uses: 3 }],
  privacy: { policy: "nobody", history: [] },
};
let agent: KoalaAccessAgent;
let root: Root;
let host: HTMLDivElement;
const set = vi.fn(async () => ({ ok: true }));
const remove = vi.fn(async () => ({ ok: true }));
const api = { grantSet: set, grantRemove: remove } as unknown as KoalaAccessClient;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  set.mockClear();
  remove.mockClear();
  agent = {
    canManage: true,
    access: { level: "full", boundaries, sources: [], reason: "owner" },
    grants: [
      {
        id: "team",
        recipient: "team",
        teamId: "sales",
        userId: null,
        level: "limited",
        boundaryId: "consult",
        ownBoundaries: null,
        decidedByUserId: "owner",
        decidedByName: "Marta",
      },
      {
        id: "everyone",
        recipient: "everyone",
        teamId: null,
        userId: null,
        level: "full",
        boundaryId: null,
        ownBoundaries: null,
        decidedByUserId: "owner",
        decidedByName: "Marta",
      },
      {
        id: "hidden-team",
        recipient: "team",
        teamId: "warehouse",
        userId: null,
        level: "hidden",
        boundaryId: null,
        ownBoundaries: null,
        decidedByUserId: "owner",
        decidedByName: "Marta",
      },
    ],
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
async function render() {
  await act(async () =>
    root.render(
      <KoalaAccessAgentView
        bot={{ id: "legal", name: "Legal" }}
        {...{ agent, company, api }}
        onChanged={async () => {}}
        onBack={() => {}}
      />,
    ),
  );
}
async function click(label: string) {
  const scope = document.querySelector('[role="dialog"]') ?? document;
  const button = [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
    (item) => item.textContent?.trim() === label || item.getAttribute("aria-label") === label,
  );
  if (!button) throw new Error(`Missing button: ${label}`);
  await act(async () => button.click());
}
async function choose(label: string) {
  const item = [...document.querySelectorAll("label")].find((node) =>
    node.textContent?.includes(label),
  );
  if (!item) throw new Error(`Missing choice: ${label}`);
  await act(async () => item.click());
}
describe("Koala agent access screens 11, 12, 15, 25, 26, 30, 32, 60", () => {
  it("lists the company before teams and explains personal precedence and the union of teams", async () => {
    await render();
    const rows = [...host.querySelectorAll("[data-access-recipient]")].map((row) =>
      row.getAttribute("data-access-recipient"),
    );
    expect(rows).toEqual(["everyone", "team", "team"]);
    expect(host.textContent).toContain("personal access, then team access, then company access");
    expect(host.textContent).toContain("everything both team accesses allow");
    expect(host.textContent).toContain("Owners and company administrators always see it");
  });
  it("new agents show only the explanation and allow adding the company first", async () => {
    agent.grants = [];
    await render();
    expect(host.textContent).toContain("For now, only the owner and company administrators see it");
    await click("Add team or person");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Everyone in the company",
    );
    expect(set).not.toHaveBeenCalled();
  });
  it("requires a chosen level after selecting a new recipient", async () => {
    await render();
    await click("Add team or person");
    await choose("Jack");
    await click("Next");
    expect(set).not.toHaveBeenCalled();
    expect(
      [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
        (button) => button.textContent === "Save",
      )?.disabled,
    ).toBe(true);
    await choose("Hidden");
    await click("Save");
    expect(set).toHaveBeenCalledWith({
      botId: "legal",
      recipient: "user",
      userId: "member",
      level: "hidden",
    });
  });
  it("reuses a named boundary without copying it", async () => {
    await render();
    await click("Access for Everyone in the company");
    await choose("Limited");
    await choose("Consultation");
    await click("Save");
    expect(set).toHaveBeenCalledWith({
      botId: "legal",
      recipient: "everyone",
      level: "limited",
      boundaryId: "consult",
    });
  });
  it("full access saves without retaining limited boundaries", async () => {
    await render();
    await click("Access for Sales");
    await choose("Full");
    await click("Save");
    expect(set).toHaveBeenCalledWith({
      botId: "legal",
      recipient: "team",
      teamId: "sales",
      level: "full",
    });
  });
  it("removing an entry calls grantRemove and explains fallback", async () => {
    await render();
    await click("Access for Sales");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "company access applies again",
    );
    await click("Remove Sales from the list");
    expect(remove).toHaveBeenCalledWith({ botId: "legal", id: "team" });
  });
});
