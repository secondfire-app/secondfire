// @vitest-environment jsdom
import type { KoalaAccessAgent, KoalaAccessCompany } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConsultantCancelInvites } from "../pages/consultant/ConsultantSettings";
import { KoalaAccessAgentView } from "./koala-access-agent";
import { KoalaAccessCompanyView } from "./koala-access-company";
import { KoalaActivityTitle, KoalaCompanyMenuItem } from "./koala-access-create";
import type { KoalaAccessClient } from "./koala-access-data";
import { koalaOwnerAgent } from "./koala-access-test-support";

const state = vi.hoisted(() => ({
  company: undefined as unknown,
  cancelInvites: undefined as unknown as () => Promise<unknown>,
}));
vi.mock("./koala-access-data", () => ({
  useKoalaAccessCompany: () => ({ data: state.company }),
  useKoalaAccessActions: () => ({ api: {}, onChanged: async () => {} }),
}));
vi.mock("../lib/query/space-rpc", () => ({
  useSpaceRpc: () => ({ consultantAdmin: { cancelInvites: () => state.cancelInvites() } }),
}));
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
const person = (
  userId: string,
  name: string,
  role: KoalaAccessCompany["people"][number]["role"],
) => ({ userId, name, email: `${userId}@example.test`, role, teamIds: [], ledTeamIds: [] });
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
  teams: [],
  people: [person("owner", "Marta", "owner"), person("member", "Elena Fontana", "member")],
  boundaries: [{ id: "view", name: "View only", boundaries, uses: 0 }],
  privacy: { policy: "owner", history: [] },
});

let host: HTMLDivElement;
let root: Root;
let company: KoalaAccessCompany;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  company = fixture();
  state.company = company;
  state.cancelInvites = vi.fn(async () => ({ ok: true }));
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
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("button")];
const button = (label: string) => {
  const found = buttons().find(
    (item) => item.textContent?.trim() === label || item.getAttribute("aria-label") === label,
  );
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
};
const click = (label: string) => act(async () => button(label).click());
const choose = async (label: string) => {
  const item = [...document.querySelectorAll("label")].find((node) =>
    node.textContent?.includes(label),
  );
  if (!item) throw new Error(`Missing choice: ${label}`);
  await act(async () => item.click());
};

describe("the «Limited» access sheet (point 3)", () => {
  const agent: KoalaAccessAgent = {
    ...structuredClone(koalaOwnerAgent),
    grants: [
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
    ],
  };
  const hint = () => document.querySelector('[data-testid="koala-access-save-hint"]');
  it("says why Save is grey until the boundaries are chosen", async () => {
    await show(
      <KoalaAccessAgentView
        bot={{ id: "legal", name: "Legal" }}
        agent={agent}
        company={company}
        api={{} as KoalaAccessClient}
        onChanged={async () => {}}
        onBack={() => {}}
      />,
    );
    await click("Access for Everyone in the company");
    // Nothing changed yet: Save is grey for the plain reason that there is nothing to save.
    expect(hint()).toBeNull();
    expect(button("Save").disabled).toBe(true);

    await choose("Limited");
    expect(hint()?.textContent).toBe("Choose the boundaries first.");
    expect(hint()?.getAttribute("role")).toBe("status");
    expect(button("Save").disabled).toBe(true);

    await choose("View only");
    expect(hint()).toBeNull();
    expect(button("Save").disabled).toBe(false);

    // Another level needs no boundaries: no reason is shown for it.
    await choose("Hidden");
    expect(hint()).toBeNull();
  });
});

// Comparison v3, ritocco 24: the row says only «Azienda», with no list of its pages after it.
describe("the «Company» row of the account menu (point 4)", () => {
  const row = () => document.querySelector('[data-testid="koala-company-menu-item"]');
  it("opens the company settings for whoever is in a shared company", async () => {
    const onOpen = vi.fn();
    await show(<KoalaCompanyMenuItem onOpen={onOpen} />);
    expect(row()?.textContent).toBe("Company");
    await act(async () => (row() as HTMLButtonElement).click());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
  it("says only «Company», whatever pages the person can open", async () => {
    company.me = { ...company.me, role: "member", canManageTeams: false };
    await show(<KoalaCompanyMenuItem onOpen={() => {}} />);
    expect(row()?.textContent).toBe("Company");
    company.me = { ...company.me, ledTeamIds: ["sales"] };
    await show(<KoalaCompanyMenuItem key="leader" onOpen={() => {}} />);
    expect(row()?.textContent).toBe("Company");
  });
  it("stays out of the menu for a one-person company, and until the company is known", async () => {
    company.me = { ...company.me, shared: false };
    await show(<KoalaCompanyMenuItem onOpen={() => {}} />);
    expect(row()).toBeNull();
    state.company = undefined;
    await show(<KoalaCompanyMenuItem key="loading" onOpen={() => {}} />);
    expect(row()).toBeNull();
  });
});

describe("the bell's list (point 8)", () => {
  it("has a title", async () => {
    await show(<KoalaActivityTitle />);
    expect(document.querySelector("h2")?.textContent).toBe("Activity");
  });
});

describe("cancelling the consultants' open invitations (point 9)", () => {
  it("is a normal button that asks before cancelling", async () => {
    await show(<ConsultantCancelInvites />);
    const open = button("Cancel open consultant invitations");
    // A full-size control, no longer the 11px line of text.
    expect(open.className).not.toContain("text-caption");
    expect(open.className).toContain("max-md:pointer-coarse:min-h-11");
    await act(async () => open.click());
    expect(state.cancelInvites).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Cancel the open consultant invitations?");

    await click("Cancel invitations");
    expect(state.cancelInvites).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("Consultant invitations cancelled");
    expect(document.body.textContent).not.toContain("Cancel the open consultant invitations?");
  });
  it("cancels nothing when the question is dismissed", async () => {
    await show(<ConsultantCancelInvites />);
    await click("Cancel open consultant invitations");
    await click("Cancel");
    expect(state.cancelInvites).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("Cancel the open consultant invitations?");
  });
  it("says when the invitations could not be cancelled", async () => {
    state.cancelInvites = vi.fn(async () => {
      throw new Error("offline");
    });
    await show(<ConsultantCancelInvites />);
    await click("Cancel open consultant invitations");
    await click("Cancel invitations");
    expect(document.body.textContent).toContain("Could not cancel the invitations.");
  });
});

describe("the people list on a phone (point 10)", () => {
  it("puts the role under the name and drops the bare shield there", async () => {
    await show(
      <KoalaAccessCompanyView
        company={company}
        userId="owner"
        api={{} as KoalaAccessClient}
        onChanged={async () => {}}
        profile={null}
      />,
    );
    // The settings open on «Azienda» (rifinitura, 21/11/2026); the people are one tab away.
    await click("People");
    const row = [...document.querySelectorAll('[data-testid="koala-access-person"]')].find((item) =>
      item.textContent?.includes("Elena Fontana"),
    )!;
    // The name spans the row; the role takes the line below it.
    expect(row.querySelector("p")?.className).toContain("max-sm:col-span-2");
    const role = button("Change role for Elena Fontana");
    expect(role.parentElement?.className).toContain("max-sm:row-start-2");
    // The worded shortcut stays on a wide screen only; on a phone the role opens the same window.
    expect(button("Make Elena Fontana a company administrator").className).toContain(
      "max-sm:hidden",
    );
  });
});
