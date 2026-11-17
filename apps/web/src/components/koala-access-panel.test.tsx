// @vitest-environment jsdom
import type { Bot, KoalaEffectiveAccess } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { koalaRequestAccessView } from "./koala-access-email";
import { KoalaAccessMemberPanel } from "./koala-access-panel";

// The checks' row label reads the agent's checks; here only its name matters.
vi.mock("../pages/shell/koala-check-tab", async (original) => ({
  ...(await original<typeof import("../pages/shell/koala-check-tab")>()),
  KoalaChecksTabLabel: () => "Checks",
}));
vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<typeof import("@lingui/react/macro")>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
let host: HTMLDivElement;
let root: Root;
let access: KoalaEffectiveAccess;
const close = vi.fn();
const bot = {
  id: "legal",
  name: "Legal",
  instructions: "Instructions visible only with the facet",
  color: "blue",
  status: "idle",
} as Bot;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  close.mockClear();
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  access = {
    level: "limited",
    reason: "grant",
    boundaries: {
      mode: "respond",
      email: false,
      files: false,
      computer: false,
      instructions: false,
      memory: false,
      activity: true,
    },
    sources: [
      {
        id: "grant",
        recipient: "team",
        teamId: "sales",
        userId: null,
        level: "limited",
        boundaryId: null,
        boundaryName: null,
        decidedByUserId: "owner",
        decidedByName: "Marta",
      },
    ],
  };
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
async function render(initialView: string | null = null) {
  await act(async () =>
    root.render(
      <KoalaAccessMemberPanel
        {...{ bot, access }}
        onClose={close}
        routines={<p>Allowed activities</p>}
        checks={<p>Allowed checks</p>}
        memory={<p>Memory contents</p>}
        computer={<p>Computer controls</p>}
        pages={<p>Allowed pages</p>}
        initialView={initialView}
      />,
    ),
  );
}
// Second look: the member's panel is the agent's card; its rows are what the tabs were.
const tabs = () =>
  [...host.querySelectorAll("[data-koala-card-row]")].map((node) =>
    node.getAttribute("data-koala-card-row"),
  );
const open = async (row: string) => {
  const button = host.querySelector<HTMLButtonElement>(`[data-koala-card-row="${row}"]`);
  expect(button, row).not.toBeNull();
  await act(async () => button!.click());
};
describe("Koala limited member screens 17, 28", () => {
  it("shows Access, Activity and Pages for R and explains every missing action", async () => {
    await render();
    expect(tabs()).toEqual(["access", "routines", "pages", "checks"]);
    expect(host.textContent).toContain("Limited access");
    await open("access");
    expect(host.textContent).toContain("send the draft yourself");
    expect(host.textContent).toContain("Marta");
    expect(host.textContent).not.toContain(bot.instructions);
    expect(host.textContent).not.toContain("Memory contents");
    expect(host.textContent).not.toContain("Computer controls");
  });
  it("C retains Pages when all three reading facets are absent", async () => {
    access.boundaries = { ...access.boundaries, mode: "act", files: true, activity: false };
    await render();
    expect(tabs()).toEqual(["access", "pages"]);
    await open("access");
    expect(host.textContent).toContain("Modifies files");
  });
  it("full access omits both limited markers but never exposes agent editing", async () => {
    access.level = "full";
    await render();
    expect(tabs()).not.toContain("access");
    expect(tabs()).toContain("instructions");
    expect(host.textContent).not.toContain("Limited access");
    expect(host.querySelector("textarea")).toBeNull();
  });
  it("removes an open facet immediately after the access result changes", async () => {
    await render();
    await open("routines");
    expect(host.textContent).toContain("Allowed activities");
    access = { ...access, boundaries: { ...access.boundaries, activity: false } };
    await render();
    // The view is no longer allowed: the card is back at its home, without that row.
    expect(host.textContent).not.toContain("Allowed activities");
    expect(tabs()).toEqual(["access", "pages"]);
  });
  it("opens on what the agent does for the member after «What it does for me»", async () => {
    await render("access");
    expect(host.textContent).toContain("send the draft yourself");
    expect(host.textContent).toContain("Limited access");
    await act(async () => host.querySelector<HTMLButtonElement>("[data-koala-card-back]")!.click());
    expect(tabs()).toEqual(["access", "routines", "pages", "checks"]);
  });
  it("goes to the access view when «What it does for me» is asked with the card already open", async () => {
    await render();
    expect(host.textContent).not.toContain("send the draft yourself");
    await act(async () => koalaRequestAccessView(bot.id));
    expect(host.textContent).toContain("send the draft yourself");
    // Another agent's request leaves this card where it is.
    await act(async () => host.querySelector<HTMLButtonElement>("[data-koala-card-back]")!.click());
    await act(async () => koalaRequestAccessView("another-agent"));
    expect(host.textContent).not.toContain("send the draft yourself");
  });
  it("keeps the Close panel button usable on every member tab", async () => {
    await render();
    await act(async () =>
      (host.querySelector('[aria-label="Close panel"]') as HTMLButtonElement).click(),
    );
    expect(close).toHaveBeenCalledOnce();
  });
});
