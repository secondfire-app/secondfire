// @vitest-environment jsdom
import type { KoalaPracticeDto } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({
  practices: {
    create: vi.fn(async () => ({})),
    setArchived: vi.fn(async () => ({})),
    removePerson: vi.fn(async () => ({})),
    addPerson: vi.fn(async () => ({})),
  },
}));
const data = vi.hoisted(() => ({ practices: [] as unknown[] }));

vi.mock("@lingui/react/macro", async (original) => {
  const { useLingui } = await original<typeof import("@lingui/react/macro")>();
  return { useLingui, Trans: ({ children }: { children: import("react").ReactNode }) => children };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@rakazo/ui-web", () => ({
  Button: (props: import("react").ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
  toast: { success: vi.fn(), error: vi.fn() },
  useSidebar: () => ({ state: "expanded", isMobile: false }),
}));
vi.mock("../../lib/query/space-rpc", () => ({ useSpaceRpc: () => rpc }));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    practices: {
      key: () => ["practices"],
      list: {
        queryOptions: () => ({
          queryKey: ["practices", "list"],
          queryFn: async () => ({ practices: data.practices }),
        }),
      },
      candidates: {
        queryOptions: () => ({
          queryKey: ["practices", "candidates"],
          queryFn: async () => ({
            people: [{ userId: "guest-2", name: "Ospite inventato", role: "guest" }],
          }),
        }),
      },
    },
  }),
}));

const { PracticesPage } = await import("./KoalaPractices");

const practice = (canManage: boolean): KoalaPracticeDto => ({
  id: "practice-1",
  clientId: "client-1",
  clientName: "Cliente inventato",
  title: "Pratica inventata",
  status: "open",
  createdAt: "2026-11-19T08:00:00.000Z",
  archivedAt: null,
  canManage,
  members: [
    {
      userId: "member-1",
      name: "Persona inventata",
      role: "member",
      addedAt: "2026-11-19T08:00:00.000Z",
    },
    {
      userId: "consultant-1",
      name: "Consulente inventato",
      role: "consultant",
      addedAt: "2026-11-19T08:00:00.000Z",
    },
  ],
});

async function render() {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <PracticesPage />
      </QueryClientProvider>,
    ),
  );
  // The list, then the people a manager may add, each load on their own tick.
  for (let tick = 0; tick < 3; tick++)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return root;
}
const button = (label: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === label);

afterEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
});

it("lists a practice with its client, people and roles, and lets a manager act", async () => {
  data.practices = [practice(true)];
  const root = await render();
  expect(document.body.textContent).toContain("Pratica inventata");
  expect(document.body.textContent).toContain("Cliente inventato");
  expect(document.body.textContent).toContain("Consulente inventato · Consultant");
  expect(document.querySelector("select")?.textContent).toContain("Ospite inventato · Guest");
  await act(async () => button("Archive")!.click());
  expect(rpc.practices.setArchived).toHaveBeenCalledWith({
    practiceId: "practice-1",
    archived: true,
  });
  await act(async () => root.unmount());
});

it("shows a practice without management controls to someone who may only read it", async () => {
  data.practices = [practice(false)];
  const root = await render();
  expect(document.body.textContent).toContain("Pratica inventata");
  expect(button("Archive")).toBeUndefined();
  expect(button("Remove")).toBeUndefined();
  expect(document.querySelector("select")).toBeNull();
  await act(async () => root.unmount());
});

it("opens a new practice for a new client", async () => {
  data.practices = [];
  const root = await render();
  const [client, title] = [
    ...document.querySelectorAll("input:not([type=checkbox])"),
  ] as HTMLInputElement[];
  const type = (input: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  await act(async () => {
    type(client!, "  Cliente nuovo  ");
    type(title!, "Pratica nuova");
  });
  await act(async () => button("Open practice")!.click());
  expect(rpc.practices.create).toHaveBeenCalledWith({
    clientName: "Cliente nuovo",
    title: "Pratica nuova",
  });
  await act(async () => root.unmount());
});
