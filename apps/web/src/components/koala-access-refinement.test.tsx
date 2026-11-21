// @vitest-environment jsdom
import type {
  Bot,
  KoalaAccessAgent,
  KoalaAccessBoundaries,
  KoalaAccessCompany,
  KoalaEffectiveAccess,
} from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KoalaAccessAgentView } from "./koala-access-agent";
import { KoalaBoundarySummary } from "./koala-access-boundaries";
import { KoalaAccessCompanyView } from "./koala-access-company";
import type { KoalaAccessClient } from "./koala-access-data";
import {
  KoalaAccessEntry,
  KoalaAccessMemberPanel,
  koalaAccessBotSettings,
} from "./koala-access-panel";
import { koalaOwnerAgent, koalaOwnerCompany } from "./koala-access-test-support";

const state = vi.hoisted(() => ({ company: undefined as unknown, agent: undefined as unknown }));
vi.mock("./koala-access-data", () => ({
  useKoalaAccessCompany: () => ({ data: state.company }),
  useKoalaAccessAgent: () => ({ data: state.agent }),
  useKoalaAccessActions: () => ({ api: {}, onChanged: async () => {} }),
}));
vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<typeof import("@lingui/react/macro")>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

const person = (
  userId: string,
  name: string,
  role: KoalaAccessCompany["people"][number]["role"],
  teamIds: string[] = [],
  ledTeamIds: string[] = [],
) => ({ userId, name, email: `${userId}@example.test`, role, teamIds, ledTeamIds });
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
    { id: "sales", name: "Sales", leaderUserId: "leader", memberIds: ["leader", "member", "both"] },
    { id: "warehouse", name: "Warehouse", leaderUserId: null, memberIds: ["both"] },
  ],
  people: [
    person("owner", "Marta", "owner"),
    person("companyAdmin", "Elena", "companyAdmin"),
    person("leader", "Matteo", "teamLeader", ["sales"], ["sales"]),
    person("member", "Jack", "member", ["sales"]),
    person("both", "Giulia", "member", ["sales", "warehouse"]),
  ],
  boundaries: [],
  privacy: { policy: "owner", history: [] },
});

let host: HTMLDivElement;
let root: Root;
let company: KoalaAccessCompany;
let api: KoalaAccessClient;
let lost: Array<{ id: string; name: string }>;
const grantSet = vi.fn(async (_input: unknown) => ({ ok: true }));
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  company = fixture();
  lost = [];
  grantSet.mockClear();
  api = {
    team: vi.fn(async () => ({
      team: company.teams[0]!,
      agents: [
        { id: "legal", name: "Legal", source: "team" as const, level: "limited" as const },
        { id: "support", name: "Support", source: "everyone" as const, level: "full" as const },
      ],
    })),
    teamMember: vi.fn(async () => ({ ok: true })),
    removalPreview: vi.fn(async () => ({ agents: lost })),
    personRole: vi.fn(async () => ({ ok: true })),
    grantSet,
  } as unknown as KoalaAccessClient;
  state.company = company;
  state.agent = structuredClone(koalaOwnerAgent);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const show = (content: ReactNode) => act(async () => root.render(content));
const dialog = () => document.querySelector('[role="dialog"]');
const text = () => document.body.textContent ?? "";
async function click(label: string) {
  const button = [...(dialog() ?? document).querySelectorAll<HTMLButtonElement>("button")].find(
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
const companyView = async (userId = "owner") => {
  await show(
    <KoalaAccessCompanyView
      company={company}
      userId={userId}
      api={api}
      onChanged={async () => {}}
      profile={<p>Existing company settings</p>}
    />,
  );
  // Koala fork, rifinitura (21/11/2026): the settings open on «Azienda»; these screens are «Persone».
  const people = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (tab) => tab.textContent === "People",
  );
  if (people) await act(async () => people.click());
};

// Every stored combination, including flags left behind under "Only respond".
const flags = [false, true];
const combinations: KoalaAccessBoundaries[] = (["respond", "act"] as const).flatMap((mode) =>
  flags.flatMap((email) =>
    flags.flatMap((files) =>
      flags.flatMap((computer) =>
        flags.flatMap((instructions) =>
          flags.flatMap((memory) =>
            flags.map((activity) => ({
              mode,
              email,
              files,
              computer,
              instructions,
              memory,
              activity,
            })),
          ),
        ),
      ),
    ),
  ),
);
const bot = { id: "legal", name: "Legal", instructions: "", color: "blue", status: "idle" } as Bot;
const limited = (boundaries: KoalaAccessBoundaries): KoalaEffectiveAccess => ({
  level: "limited",
  reason: "grant",
  boundaries,
  sources: [],
});

describe("saved boundaries are described from the real boundaries (12, 26, 17, 28)", () => {
  it.each(combinations)("summary and member card agree for %j", async (boundaries) => {
    const acts = boundaries.mode === "act";
    const does = {
      email: acts && boundaries.email,
      files: acts && boundaries.files,
      computer: acts && boundaries.computer,
    };
    await show(<KoalaBoundarySummary boundaries={boundaries} />);
    const summary = host.textContent ?? "";
    // What it does first, then what it does not, as one sentence.
    const parts = [
      { allowed: does.email, text: does.email ? "sends email" : "does not send email" },
      { allowed: does.files, text: does.files ? "modifies files" : "does not modify files" },
      {
        allowed: does.computer,
        text: does.computer ? "uses the computer" : "does not use the computer",
      },
    ];
    const ordered = [
      ...parts.filter((part) => part.allowed),
      ...parts.filter((part) => !part.allowed),
    ]
      .map((part) => part.text)
      .join(", ");
    const actions = acts
      ? ordered.charAt(0).toUpperCase() + ordered.slice(1)
      : "Only answers and prepares drafts";
    const shown = [
      boundaries.instructions ? "instructions" : null,
      boundaries.memory ? "memory" : null,
      boundaries.activity ? "activity" : null,
    ].filter(Boolean);
    expect(summary).toBe(
      `${actions}. ${shown.length ? `Shows ${shown.join(", ")}.` : "Does not show instructions, memory or activity."}`,
    );

    // Second look: what the agent does for the member is the card's access view.
    await show(
      <KoalaAccessMemberPanel bot={bot} access={limited(boundaries)} initialView="access" />,
    );
    const rows = (list: string) =>
      [...host.querySelectorAll(`[data-access-list="${list}"] li`)].map((row) => ({
        text: row.textContent ?? "",
        allowed: row.getAttribute("data-allowed") === "true",
      }));
    const allowed = (list: string, start: string) =>
      rows(list).find((row) => row.text.startsWith(start))?.allowed;
    expect(allowed("does", "Answers and prepares drafts")).toBe(true);
    expect(allowed("does", "Sends email")).toBe(does.email || undefined);
    expect(allowed("does", "Does not send email")).toBe(does.email ? undefined : false);
    expect(allowed("does", "Modifies files")).toBe(does.files || undefined);
    expect(allowed("does", "Does not modify files")).toBe(does.files ? undefined : false);
    expect(allowed("does", "Uses the computer")).toBe(does.computer || undefined);
    expect(allowed("does", "Does not use the computer")).toBe(does.computer ? undefined : false);
    expect(allowed("sees", "You see its instructions")).toBe(boundaries.instructions || undefined);
    expect(allowed("sees", "You see its memory")).toBe(boundaries.memory || undefined);
    expect(allowed("sees", "You see its activity")).toBe(boundaries.activity || undefined);
    // What is allowed always comes before what is not.
    for (const list of ["does", "sees"]) {
      const order = rows(list)
        .filter((row) => !row.text.startsWith("Does not make purchases"))
        .map((row) => row.allowed);
      expect(order).toEqual([...order].sort((a, b) => Number(b) - Number(a)));
    }
  });
});

describe("removing a person from a team says what the person loses (04)", () => {
  const open = async (name: string, userId = "owner") => {
    await companyView(userId);
    await click("Teams");
    await click("Open Sales");
    await click(`Remove ${name}`);
  };
  const effect = () =>
    document.querySelector('[data-testid="koala-access-removal-effect"]')?.textContent;
  it("names the agents lost with the team and that personal access stays", async () => {
    lost = [
      { id: "purchases", name: "Purchases" },
      { id: "support", name: "Support" },
    ];
    await open("Jack");
    expect(effect()).toBe(
      "Jack will no longer use the agents given to Sales: Purchases and Support.",
    );
    expect(dialog()?.textContent).toContain("Access given to Jack directly does not change.");
    expect(dialog()?.textContent).toContain(
      "Chats they opened remain theirs to read, without writing.",
    );
  });
  it("never promises other teams or other agents the person does not have", async () => {
    lost = [{ id: "legal", name: "Legal" }];
    await open("Jack");
    expect(dialog()?.textContent).toContain("Jack stays in the company.");
    expect(dialog()?.textContent).not.toContain("other teams");
    expect(dialog()?.textContent).not.toContain("keep access");
  });
  it("says so plainly when the effective access loses nothing", async () => {
    await open("Giulia");
    expect(effect()).toBe("Giulia does not lose any agent.");
    expect(dialog()?.textContent).toContain(
      "Giulia stays in the company and in their other teams.",
    );
  });
  it("tells a team leader that only the agents the leader sees are counted", async () => {
    company.me = {
      ...company.me,
      role: "teamLeader",
      ledTeamIds: ["sales"],
      canManageAgents: false,
      canManageTeams: false,
      canAppointCompanyAdmins: false,
      canManagePrivacy: false,
    };
    await open("Jack", "leader");
    expect(dialog()?.textContent).toContain("This counts only the agents you can see.");
  });
  it("an owner is not shown the leader's caveat", async () => {
    await open("Jack");
    expect(dialog()?.textContent).not.toContain("This counts only the agents you can see.");
  });
});

describe("company screens after the comparison (02, 03, 05, 07, 08)", () => {
  it("titles the agents of a team with their number and the add sheet with the team", async () => {
    await companyView();
    await click("Teams");
    await click("Open Sales");
    expect(text()).toContain("Agents it uses 2");
    await click("Add people");
    expect(dialog()?.textContent).toContain("Add to Sales");
  });
  it("gives the owner a short way to make a member a company administrator", async () => {
    await companyView();
    await click("Make Jack a company administrator");
    // The role window opens on the choice already made: Save is the confirmation.
    await click("Save");
    expect(api.personRole).toHaveBeenCalledExactlyOnceWith({
      userId: "member",
      role: "companyAdmin",
      teamIds: [],
    });
  });
  it("offers the short way only to the owner, and only beside members", async () => {
    await companyView();
    const labels = () =>
      [...document.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"));
    expect(labels()).toContain("Make Giulia a company administrator");
    expect(labels()).not.toContain("Make Matteo a company administrator");
    expect(labels()).not.toContain("Make Elena a company administrator");
    company.me = { ...company.me, role: "companyAdmin", canAppointCompanyAdmins: false };
    await companyView("companyAdmin");
    expect(labels().some((label) => label?.startsWith("Make "))).toBe(false);
  });
  it("marks the viewer's own row and leaves the owner without a role command", async () => {
    await companyView();
    expect(text()).toContain("Martayou");
    const labels = [...document.querySelectorAll("button")].map((button) =>
      button.getAttribute("aria-label"),
    );
    expect(labels).not.toContain("Change role for Marta");
  });
  it("describes the active private-chat policy after merging stage two", async () => {
    await companyView();
    await click("Privacy");
    expect(text()).toContain(
      "This is the company rule for private chats. Only the owner can change it.",
    );
    expect(text()).not.toContain("coming soon");
  });
  it("shows a member the answer in full text inside a bordered box", async () => {
    company.me = {
      ...company.me,
      role: "member",
      canManageAgents: false,
      canManageTeams: false,
      canAppointCompanyAdmins: false,
      canManagePrivacy: false,
    };
    await companyView("member");
    await click("Privacy");
    const answer = document.querySelector('[data-testid="koala-access-privacy-answer"]');
    expect(answer?.textContent).toContain("You and the owner, Marta, can read your private chats.");
    expect(answer?.className).toContain("text-foreground");
    expect(answer?.className).toContain("border");
    expect(answer?.className).not.toContain("bg-muted");
  });
});

describe("agent access screens after the comparison (15, 60)", () => {
  const agent = (): KoalaAccessAgent => ({ ...structuredClone(koalaOwnerAgent), grants: [] });
  const agentView = (value = agent()) =>
    show(
      <KoalaAccessAgentView
        bot={{ id: "legal", name: "Legal" }}
        agent={value}
        company={company}
        api={api}
        onChanged={async () => {}}
        onBack={() => {}}
      />,
    );
  it("does not repeat that managers always see a new agent", async () => {
    await agentView();
    expect(text()).toContain("For now, only the owner and company administrators see it.");
    expect(text()).not.toContain("Owners and company administrators always see it.");
  });
  it("adds several teams and people together with one access", async () => {
    await agentView();
    await click("Add team or person");
    expect(dialog()?.textContent).toContain("Sales3 people");
    expect(dialog()?.textContent).toContain("GiuliaSales, Warehouse");
    expect(dialog()?.textContent).toContain("Everyone in the company5 people");
    const next = () =>
      [...dialog()!.querySelectorAll<HTMLButtonElement>("button")].find(
        (button) => button.textContent === "Next",
      );
    expect(next()?.disabled).toBe(true);
    await choose("Warehouse");
    await choose("Jack");
    expect(next()?.disabled).toBe(false);
    await click("Next");
    expect(dialog()?.textContent).toContain("Access for Warehouse and Jack");
    await choose("Hidden");
    await click("Save");
    expect(grantSet.mock.calls.map(([input]) => input)).toEqual([
      { botId: "legal", recipient: "team", teamId: "warehouse", level: "hidden" },
      { botId: "legal", recipient: "user", userId: "member", level: "hidden" },
    ]);
  });
});

describe("the access pill is one tap away on every tab of the agent panel", () => {
  const Panel = koalaAccessBotSettings(
    // As the agent's panel does: the pill in its own row under the tabs, or under the koala.
    (props: { bot: Bot; view?: string; onExport: () => Promise<void> }) => (
      <>
        <p>Management controls</p>
        <KoalaAccessEntry bar={props.view !== "settings"} />
      </>
    ),
  );
  const pills = () =>
    [...host.querySelectorAll("button")].filter((button) =>
      button.textContent?.includes("Who can use it"),
    );
  it.each(["computer", "routines", "pages", "checks"])(
    "shows one pill under the tabs of the %s tab and opens the list in one tap",
    async (view) => {
      await show(<Panel bot={bot} view={view} onExport={async () => {}} />);
      expect(host.querySelector('[data-testid="koala-access-entry-bar"]')).not.toBeNull();
      expect(pills()).toHaveLength(1);
      await act(async () => pills()[0]!.click());
      expect(host.querySelector('[data-testid="koala-access-agent"]')).not.toBeNull();
    },
  );
  it("keeps a single pill, under the name, on the tab that shows the name", async () => {
    await show(<Panel bot={bot} view="settings" onExport={async () => {}} />);
    expect(host.querySelector('[data-testid="koala-access-entry-bar"]')).toBeNull();
    expect(pills()).toHaveLength(1);
  });
  it("never shows it in a one-person company", async () => {
    state.company = structuredClone(koalaOwnerCompany);
    await show(<Panel bot={bot} view="computer" onExport={async () => {}} />);
    expect(pills()).toHaveLength(0);
  });
});
