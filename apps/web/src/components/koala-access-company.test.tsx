// @vitest-environment jsdom
import type { KoalaAccessCompany } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KoalaAccessCompanyView } from "./koala-access-company";
import type { KoalaAccessClient } from "./koala-access-data";

vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<typeof import("@lingui/react/macro")>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

const fixture = (): KoalaAccessCompany => ({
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
    { id: "sales", name: "Sales", leaderUserId: "leader", memberIds: ["leader", "member"] },
    { id: "warehouse", name: "Warehouse", leaderUserId: null, memberIds: ["second"] },
  ],
  people: [
    {
      userId: "owner",
      name: "Marta",
      email: "marta@example.test",
      role: "owner",
      teamIds: [],
      ledTeamIds: [],
    },
    {
      userId: "companyAdmin",
      name: "Elena",
      email: "elena@example.test",
      role: "companyAdmin",
      teamIds: [],
      ledTeamIds: [],
    },
    {
      userId: "leader",
      name: "Matteo",
      email: "matteo@example.test",
      role: "teamLeader",
      teamIds: ["sales"],
      ledTeamIds: ["sales"],
    },
    {
      userId: "member",
      name: "Jack",
      email: "jack@example.test",
      role: "member",
      teamIds: ["sales"],
      ledTeamIds: [],
    },
    {
      userId: "second",
      name: "Luca",
      email: "luca@example.test",
      role: "member",
      teamIds: ["warehouse"],
      ledTeamIds: [],
    },
  ],
  boundaries: [],
  privacy: {
    policy: "owner",
    history: [
      {
        id: "change",
        policy: "owner",
        changedByUserId: "owner",
        changedByName: "Marta",
        createdAt: "2026-11-16T10:00:00.000Z",
      },
    ],
  },
});
let host: HTMLDivElement;
let root: Root;
let company: KoalaAccessCompany;
let api: KoalaAccessClient;
const changed = vi.fn(async () => {});
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  company = fixture();
  api = {
    team: vi.fn(async () => ({
      team: company.teams[0]!,
      agents: [
        { id: "legal", name: "Legal", source: "team" as const, level: "limited" as const },
        { id: "support", name: "Support", source: "everyone" as const, level: "full" as const },
      ],
    })),
    teamMember: vi.fn(async () => ({ ok: true })),
    removalPreview: vi.fn(async () => ({ agents: [{ id: "legal", name: "Legal" }] })),
    teamSave: vi.fn(async () => ({ id: "new-team" })),
    teamRemove: vi.fn(async () => ({ ok: true })),
    teamLeader: vi.fn(async () => ({ ok: true })),
    personRole: vi.fn(async () => ({ ok: true })),
    privacySet: vi.fn(async () => ({ ok: true })),
  } as unknown as KoalaAccessClient;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  changed.mockClear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
async function render(userId = "owner") {
  await act(async () =>
    root.render(
      <KoalaAccessCompanyView
        company={company}
        userId={userId}
        api={api}
        onChanged={changed}
        profile={<p>Existing company settings</p>}
      />,
    ),
  );
  // Koala fork, rifinitura (21/11/2026): the settings open on «Azienda»; these screens are «Persone».
  const people = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (tab) => tab.textContent === "People",
  );
  if (people) await act(async () => people.click());
}
const text = () => document.body.textContent ?? "";
const buttons = () => [
  ...(document.querySelector('[role="dialog"]') ?? document).querySelectorAll<HTMLButtonElement>(
    "button",
  ),
];
async function click(label: string) {
  const button = buttons().find(
    (b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label,
  );
  if (!button) throw new Error(`Missing button: ${label}`);
  await act(async () => button.click());
}
async function select(label: string) {
  const item = [...document.querySelectorAll("label")].find((node) =>
    node.textContent?.includes(label),
  );
  if (!item) throw new Error(`Missing choice: ${label}`);
  await act(async () => item.click());
}

describe("Koala company screens 01–08, 19, 21–24", () => {
  it("keeps the existing company profile and collapses permissions in a one-person company", async () => {
    company.me.shared = false;
    await render();
    expect(host.querySelector("p")?.textContent).toBe("Existing company settings");
    const permissions = host.querySelector("details");
    expect(permissions?.querySelector("summary")?.textContent).toBe("Permessi e deleghe");
    expect(permissions?.open).toBe(false);
    expect(host.querySelector('[role="tab"]')).toBeNull();
  });
  it("shows team leaders, people and the agents used without offering agent selection", async () => {
    await render();
    await click("Teams");
    expect(text()).toContain("Sales");
    expect(text()).toContain("Matteo");
    await click("Open Sales");
    expect(text()).toContain("Legal");
    expect(document.querySelector('[data-team-agent="legal"]')?.textContent).toContain(
      "Team access",
    );
    expect(document.querySelector('[data-team-agent="legal"]')?.textContent).toContain("Limited");
    expect(document.querySelector('[data-team-agent="support"]')?.textContent).toContain(
      "Company access",
    );
    expect(document.querySelector('[data-team-agent="support"]')?.textContent).toContain("Full");
    expect(document.querySelector('[data-person-id="leader"]')?.textContent).not.toContain(
      "Remove",
    );
    expect(document.querySelector('[data-person-id="member"]')?.textContent).toContain("Remove");
  });
  it("adds people without taking them out of their existing teams", async () => {
    await render();
    await click("Teams");
    await click("Open Sales");
    await click("Add people");
    expect(text()).toContain("Warehouse");
    await select("Luca");
    await click("Add");
    expect(api.teamMember).toHaveBeenCalledExactlyOnceWith({
      teamId: "sales",
      userId: "second",
      present: true,
    });
  });
  it("previews actual lost agents and waits for confirmation before removing a person", async () => {
    await render();
    await click("Teams");
    await click("Open Sales");
    await click("Remove Jack");
    expect(api.removalPreview).toHaveBeenCalledWith({ teamId: "sales", userId: "member" });
    expect(text()).toContain("Legal");
    expect(api.teamMember).not.toHaveBeenCalled();
    await click("Remove from team");
    expect(api.teamMember).toHaveBeenCalledWith({
      teamId: "sales",
      userId: "member",
      present: false,
    });
  });
  it("lets leaders manage only teams they lead, without changing their leader", async () => {
    company.me = {
      ...company.me,
      role: "teamLeader",
      ledTeamIds: ["sales"],
      canManageAgents: false,
      canManageTeams: false,
      canAppointCompanyAdmins: false,
      canManagePrivacy: false,
    };
    await render("leader");
    await click("Teams");
    expect(buttons().some((b) => b.textContent === "New team")).toBe(false);
    expect(text()).not.toContain("Warehouse");
    await click("Open Sales");
    expect(buttons().some((b) => b.textContent === "Change")).toBe(false);
    expect(buttons().some((b) => b.getAttribute("aria-label") === "Add people")).toBe(true);
  });
  it("only the owner can appoint company administrators and no one can transfer ownership", async () => {
    await render();
    await click("Change role for Jack");
    expect(text()).toContain("Company administrator");
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Owner");
    expect(buttons().find((b) => b.textContent === "Save")?.disabled).toBe(true);
    await select("Team leader");
    await select("Warehouse");
    await click("Save");
    expect(api.personRole).toHaveBeenCalledWith({
      userId: "member",
      role: "teamLeader",
      teamIds: ["warehouse"],
    });
  });
  it("company administrators may assign leaders but cannot edit another administrator", async () => {
    company.me = {
      ...company.me,
      role: "companyAdmin",
      canAppointCompanyAdmins: false,
      canManagePrivacy: false,
    };
    await render("companyAdmin");
    expect(buttons().some((b) => b.getAttribute("aria-label") === "Change role for Elena")).toBe(
      false,
    );
    await click("Change role for Jack");
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain(
      "Company administrator",
    );
  });
  it("saves the privacy policy with real reader names and dated history", async () => {
    await render();
    await click("Privacy");
    expect(text()).toContain("Marta");
    expect(text()).toContain("Elena");
    expect(text()).toContain("2026");
    await select("Owner and company administrators");
    await click("Save");
    expect(api.privacySet).toHaveBeenCalledWith({ policy: "owner_and_admins" });
  });
  it("members see the privacy rule without controls or future reading-audit promises", async () => {
    company.me = {
      ...company.me,
      role: "member",
      canManageAgents: false,
      canManageTeams: false,
      canAppointCompanyAdmins: false,
      canManagePrivacy: false,
    };
    await render("member");
    await click("Privacy");
    expect(text()).toContain("Marta");
    expect(document.querySelector('input[type="radio"]')).toBeNull();
    expect(text()).not.toContain("opens your private chat");
    expect(buttons().some((b) => b.textContent === "Teams")).toBe(false);
  });
});
