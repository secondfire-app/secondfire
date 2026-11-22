// @vitest-environment jsdom
import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "../../lib/query/query";
import { KoalaProjectsSection } from "../projects/koala-projects-section";
import { KoalaTeamsSidebar } from "./koala-teams";

/**
 * Koala fork, barra dell'owner (22/11/2026). On the owner's phone the sidebar had no «Progetti»
 * at all, though his project was there. A first read that fails (the phone lost the network, the
 * server was restarting for an update) left the section out, in silence, until the page was
 * reloaded: nothing asked again. A failed read now says so under the section's heading, with
 * «Riprova», and is asked again when the app comes back in front.
 */
const reads = vi.hoisted(() => ({
  projects: (() => Promise.reject(new Error("offline"))) as () => Promise<unknown>,
  teams: (() => Promise.reject(new Error("offline"))) as () => Promise<unknown>,
}));
vi.mock("../../lib/query/query", async (original) => {
  const { QueryClient } = await import("@tanstack/react-query");
  return {
    ...(await original<typeof import("../../lib/query/query")>()),
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    useSpaceQueries: () => ({
      practices: {
        key: () => ["practices"],
        projects: {
          queryOptions: (options: object) => ({
            queryKey: ["practices", "projects"],
            queryFn: () => reads.projects(),
            ...options,
          }),
        },
      },
    }),
  };
});
// The tests' stand-in for the macro has no «Trans»: it draws its text.
vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<typeof import("@lingui/react/macro")>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./koala-chats-data", () => ({
  useKoalaChatsContext: () => ({
    threadId: undefined,
    list: { data: { chats: [], agents: [], company: { name: "Prova", managers: [] } } },
    rpc: { koalaTeams: { list: () => reads.teams() } },
  }),
}));
vi.mock("@rakazo/ui-web", async (original) => ({
  ...(await original<typeof import("@rakazo/ui-web")>()),
  useSidebar: () => ({ state: "expanded", isMobile: true }),
}));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  reads.projects = () => Promise.reject(new Error("offline"));
  reads.teams = () => Promise.reject(new Error("offline"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  queryClient.clear();
  vi.unstubAllGlobals();
});

const nav = {
  openProject: vi.fn(),
  openNewChat: vi.fn(),
  openChat: vi.fn(),
  openArchive: vi.fn(),
  openMemory: vi.fn(),
  openAccountant: vi.fn(),
};
const render = async (node: ReactNode) => {
  await act(async () =>
    root.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>),
  );
  await settle();
};
/** The query answers and tells React on a later task, not in the same one. */
const settle = async () => {
  for (let turn = 0; turn < 3; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};
/** The app goes behind another one and comes back in front. */
const comeBack = async () => {
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await settle();
};
const failed = (section: string) => host.querySelector(`[data-koala-section-failed="${section}"]`);

describe("«Progetti» when its read fails", () => {
  it("keeps its heading, says so and offers «Riprova»", async () => {
    await render(<KoalaProjectsSection nav={nav} />);
    expect(failed("projects")?.querySelector("h2")?.textContent).toBe("Projects");
    expect(failed("projects")?.textContent).toContain("Could not load the projects.");
    reads.projects = () => Promise.resolve({ projects: [], canCreate: true });
    await act(async () => failed("projects")?.querySelector("button")?.click());
    await settle();
    expect(failed("projects")).toBeNull();
    expect(host.querySelector("[data-koala-projects]")?.textContent).toContain("No projects");
  });

  it("stays, with «Riprova» held, while it is being read again", async () => {
    await render(<KoalaProjectsSection nav={nav} />);
    reads.projects = () => new Promise(() => undefined);
    await act(async () => failed("projects")?.querySelector("button")?.click());
    await settle();
    expect(failed("projects")?.textContent).toContain("Could not load the projects.");
    expect(failed("projects")?.querySelector("button")?.disabled).toBe(true);
  });

  it("is read again when the app comes back in front", async () => {
    await render(<KoalaProjectsSection nav={nav} />);
    expect(failed("projects")).not.toBeNull();
    reads.projects = () => Promise.resolve({ projects: [], canCreate: true });
    await comeBack();
    expect(failed("projects")).toBeNull();
    expect(host.querySelector("[data-koala-projects]")).not.toBeNull();
  });

  it("is still not there for a person with no projects who may not open one", async () => {
    reads.projects = () => Promise.resolve({ projects: [], canCreate: false });
    await render(<KoalaProjectsSection nav={nav} />);
    expect(host.textContent).toBe("");
  });
});

describe("«Team» when its read fails", () => {
  it("keeps its heading, says so and offers «Riprova»", async () => {
    await render(<KoalaTeamsSidebar />);
    expect(failed("teams")?.querySelector("h2")?.textContent).toBe("Teams");
    expect(failed("teams")?.textContent).toContain("Could not load the teams.");
    reads.teams = () => Promise.resolve({ teams: [], canCreate: true });
    await act(async () => failed("teams")?.querySelector("button")?.click());
    await settle();
    expect(failed("teams")).toBeNull();
    expect(host.querySelector("[data-koala-teams]")).not.toBeNull();
  });

  it("is read again when the app comes back in front", async () => {
    await render(<KoalaTeamsSidebar />);
    expect(failed("teams")).not.toBeNull();
    reads.teams = () => Promise.resolve({ teams: [], canCreate: true });
    await comeBack();
    expect(failed("teams")).toBeNull();
    expect(host.querySelector("[data-koala-teams]")).not.toBeNull();
  });
});
