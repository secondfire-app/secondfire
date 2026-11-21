// @vitest-environment jsdom
import type { KoalaProjectDto } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

/**
 * Koala fork, progetti (21/11/2026): the sidebar's «Progetti» section and a project's page, in
 * place of the practices screen. Bozze di Leonardo 1, 2 e 3.
 */
const rpc = vi.hoisted(() => ({
  practices: {
    update: vi.fn(async () => ({})),
    setPinned: vi.fn(async () => ({})),
    setArchived: vi.fn(async () => ({})),
  },
}));
const data = vi.hoisted(() => ({ projects: [] as unknown[] }));

vi.mock("@lingui/react/macro", async (original) => {
  const { useLingui } = await original<typeof import("@lingui/react/macro")>();
  return { useLingui, Trans: ({ children }: { children: ReactNode }) => children };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@rakazo/ui-web", () => {
  const Pass = ({ children }: { children?: ReactNode }) => children ?? null;
  return {
    cn: (...parts: unknown[]) => parts.filter(Boolean).join(" "),
    Button: (props: import("react").ButtonHTMLAttributes<HTMLButtonElement>) => (
      <button type="button" {...props} />
    ),
    toast: { success: vi.fn(), error: vi.fn() },
    useSidebar: () => ({ state: "expanded", isMobile: false }),
    BotAvatar: () => <span data-avatar="" />,
    GroupAvatar: () => <span data-group-avatar="" />,
    DropdownMenu: Pass,
    DropdownMenuGroup: Pass,
    DropdownMenuSub: Pass,
    DropdownMenuLabel: Pass,
    DropdownMenuSeparator: () => null,
    DropdownMenuSubContent: () => null,
    DropdownMenuSubTrigger: () => null,
    DropdownMenuContent: () => null,
    DropdownMenuItem: () => null,
    DropdownMenuTrigger: ({ children }: { children: ReactNode }) => (
      <button type="button" data-more="">
        {children}
      </button>
    ),
    Dialog: Pass,
    DialogContent: Pass,
    DialogDescription: Pass,
    DialogFooter: Pass,
    DialogHeader: Pass,
    DialogTitle: Pass,
    Input: (props: import("react").InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  };
});
vi.mock("../../lib/auth/auth", () => ({
  authClient: { useSession: () => ({ data: { user: { id: "user-me" } } }) },
}));
vi.mock("../../lib/query/space-rpc", () => ({ useSpaceRpc: () => rpc }));
vi.mock("../../lib/query/query", () => {
  const options = (key: string, value: () => unknown) => ({
    queryOptions: () => ({ queryKey: [key], queryFn: async () => value() }),
  });
  return {
    useSpaceQueries: () => ({
      practices: {
        key: () => ["practices"],
        projects: options("projects", () => ({ projects: data.projects, canCreate: true })),
        project: options("project", () => ({
          project: data.projects[0],
          files: [
            {
              id: "file-1",
              kind: "artifact",
              name: "home-v3.png",
              mimeType: "image/png",
              by: "Giulia",
              at: "2026-11-21T11:50:00.000Z",
              versionId: null,
              threadId: "thread-1",
            },
          ],
          memory: { folder: "progetti/sito-web", sheets: 2, updatedAt: null },
        })),
        candidates: options("candidates", () => ({ people: [] })),
      },
      koalaChats: { list: options("chats", () => ({ agents: [] })) },
      koalaTeams: { list: options("teams", () => ({ teams: [], canCreate: false })) },
      bots: {
        list: options("bots", () => [{ id: "bot-1", name: "Coordinatore", koalaRole: "Regista" }]),
      },
    }),
  };
});

const { KoalaPractices } = await import("./KoalaPractices");
const { KoalaProjectPage } = await import("../projects/koala-project-page");

const today = new Date();
const day = (offset: number) => {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const project = (over: Partial<KoalaProjectDto> = {}): KoalaProjectDto => ({
  id: "project-1",
  clientId: "client-1",
  clientName: "Bianchi Srl",
  title: "Sito web",
  status: "open",
  stage: "in_progress",
  dueDate: day(0),
  doneAt: null,
  deletedAt: null,
  memoryFolder: "progetti/sito-web",
  createdAt: "2026-11-19T08:00:00.000Z",
  archivedAt: null,
  canManage: true,
  canDelete: true,
  members: [
    { userId: "user-me", name: "Matteo", role: "member", addedAt: "2026-11-19T08:00:00.000Z" },
    { userId: "user-jack", name: "Jack", role: "member", addedAt: "2026-11-19T08:00:00.000Z" },
  ],
  pinned: true,
  createdByUserId: "user-me",
  chats: [
    {
      threadId: "thread-1",
      botId: "bot-1",
      teamId: null,
      title: "Piano del sito",
      createdAt: "2026-11-19T08:00:00.000Z",
      updatedAt: new Date().toISOString(),
      unread: true,
    },
  ],
  agents: [
    { kind: "team", id: "team-1", name: "Sito web" },
    { kind: "agent", id: "bot-1", name: "Coordinatore" },
  ],
  fileCount: 1,
  ...over,
});

async function render(node: ReactNode) {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  for (let tick = 0; tick < 3; tick++)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return root;
}
const button = (text: string) =>
  [...document.querySelectorAll("button")].find((item) => item.textContent?.includes(text));

afterEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
});

it("lists the projects in the sidebar with stage, client and a due date that turns red today", async () => {
  data.projects = [
    project(),
    project({
      id: "project-2",
      title: "Nuovo logo",
      stage: "done",
      doneAt: "2026-11-14T10:00:00.000Z",
      pinned: false,
      chats: [],
      clientName: null,
      clientId: null,
    }),
  ];
  const navigate = vi.fn();
  const root = await render(
    <KoalaPractices card navigate={navigate} setMobileSidebarOpen={vi.fn()} />,
  );
  const section = document.querySelector("[data-koala-projects]")!;
  expect(section.textContent).toContain("Projects");
  expect(section.textContent).toContain("Sito web");
  expect(section.textContent).toContain("In progress");
  expect(section.textContent).toContain("Bianchi Srl");
  const late = [...section.querySelectorAll(".text-destructive")].map((node) => node.textContent);
  expect(late).toEqual(["due today"]);
  expect(section.textContent).toContain("Done");
  expect(section.textContent).toMatch(/finished on (Nov 14|14 nov)/);
  // Only a project with chats has the «N chat» key; it opens the chats in place.
  const key = button("1 chat")!;
  expect(key.getAttribute("aria-expanded")).toBe("false");
  await act(async () => key.click());
  expect(section.textContent).toContain("Project page");
  expect(section.textContent).toContain("Piano del sito");
  expect(section.textContent).toContain("New chat in the project");
  await act(async () => button("Piano del sito")!.click());
  expect(navigate).toHaveBeenCalledWith("/app/bot-1?chat=thread-1");
  await act(async () => root.unmount());
});

it("shows a project's page: stage, due date, people, chats, files and memory folder", async () => {
  data.projects = [project()];
  const nav = {
    openProject: vi.fn(),
    openNewChat: vi.fn(),
    openChat: vi.fn(),
    openArchive: vi.fn(),
    openMemory: vi.fn(),
    openAccountant: vi.fn(),
  };
  const root = await render(<KoalaProjectPage practiceId="project-1" nav={nav} onBack={vi.fn()} />);
  const page = document.querySelector("[data-koala-project-page]")!;
  expect(page.querySelector("h1")?.textContent).toBe("Sito web");
  expect(page.textContent).toContain("Bianchi Srl");
  expect(page.textContent).toContain("Who works on it");
  // Agents before teams; «Tu» for the person, «Proprietario» for who created the project.
  expect(page.textContent).toMatch(/Coordinatore[\s\S]*Sito webTeam/);
  // Nome e ruolo: the agent's role beside its name.
  expect(page.querySelector("[data-koala-role]")?.textContent).toBe("Regista");
  expect(page.textContent).toContain("YouProject owner");
  expect(page.textContent).toContain("home-v3.png");
  expect(page.textContent).toContain("progetti/sito-web/");
  await act(async () => button("Done")!.click());
  expect(rpc.practices.update).toHaveBeenCalledWith({ practiceId: "project-1", stage: "done" });
  await act(async () => button("New chat in the project")!.click());
  expect(nav.openNewChat).toHaveBeenCalledWith("project-1");
  await act(async () => root.unmount());
});
