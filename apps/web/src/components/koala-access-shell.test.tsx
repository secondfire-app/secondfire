// @vitest-environment jsdom
import type { Bot } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { koalaAccessCompanySettings } from "./koala-access-company";
import { KoalaAccessCreationCommand } from "./koala-access-create";
import { KoalaAccessEntry, koalaAccessBotSettings } from "./koala-access-panel";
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
const Panel = koalaAccessBotSettings((_props: { bot: Bot; onExport: () => Promise<void> }) => (
  <>
    <p>Management controls</p>
    <KoalaAccessEntry />
  </>
));
const Settings = koalaAccessCompanySettings(() => <p>Existing settings</p>);
const bot = { id: "legal", name: "Legal", instructions: "", color: "blue", status: "idle" } as Bot;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  state.company = structuredClone(koalaOwnerCompany);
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
async function render(content: ReactNode = <Panel bot={bot} onExport={async () => {}} />) {
  await act(async () => root.render(content));
}
describe("Koala shell screens 10, 18–20, 29 and live demotion", () => {
  it("shows the access pill only to managers in a shared company", async () => {
    await render();
    expect(host.textContent).not.toContain("Who can use it");
    state.company = { ...koalaOwnerCompany, me: { ...koalaOwnerCompany.me, shared: true } };
    await render();
    expect(host.textContent).toContain("Who can use it");
  });
  it("replaces an already-open management panel after demotion", async () => {
    await render();
    expect(host.textContent).toContain("Management controls");
    state.agent = {
      ...koalaOwnerAgent,
      canManage: false,
      access: {
        ...koalaOwnerAgent.access,
        level: "limited",
        boundaries: {
          mode: "respond",
          email: false,
          files: false,
          computer: false,
          memory: false,
          instructions: false,
          activity: false,
        },
        reason: "grant",
      },
    };
    await render();
    expect(host.textContent).not.toContain("Management controls");
    expect(host.textContent).toContain("Limited access");
  });
  it("keeps the one-person profile visible with permissions collapsed", async () => {
    await render(<Settings />);
    expect(host.querySelector("p")?.textContent).toBe("Existing settings");
    expect(host.querySelector("details")?.open).toBe(false);
  });
  it("replaces New agent with an explanation naming an administrator for members", async () => {
    state.company = {
      ...koalaOwnerCompany,
      me: { ...koalaOwnerCompany.me, canManageAgents: false, shared: true, role: "member" },
      people: [{ userId: "elena", name: "Elena", role: "companyAdmin" }],
    };
    await render(
      <KoalaAccessCreationCommand>
        <button type="button">Create agent action</button>
      </KoalaAccessCreationCommand>,
    );
    expect(host.textContent).toContain("ask Elena");
    expect(host.querySelector("button")).toBeNull();
  });
  it("keeps agent creation available for the owner", async () => {
    await render(
      <KoalaAccessCreationCommand>
        <button type="button">Create agent action</button>
      </KoalaAccessCreationCommand>,
    );
    expect(host.querySelector("button")?.textContent).toBe("Create agent action");
  });
});
