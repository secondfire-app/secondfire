// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { RpcClient } from "../../lib/rpc";
import { MemoryRoutePage } from "./koala-memory-route";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@lingui/react/macro", () => {
  const t = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((text, part, index) => text + part + (values[index] ?? ""), "");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children: import("react").ReactNode }) => children,
    Plural: ({ value, one, other }: { value: number; one: string; other: string }) =>
      (value === 1 ? one : other).replace("#", String(value)),
  };
});
vi.mock("@rakazo/ui-web", () => ({ LogoAvatar: () => null }));
vi.mock("@rakazo/ui-web/hooks/use-mobile", () => ({ useIsMobile: () => true }));
vi.mock("./MemoryMap", () => ({ MemoryMap: () => null }));

const sheet = (name: string) => ({
  path: `legale/${name}.md`,
  folder: "legale",
  agentName: "Legale",
  title: name,
  description: "",
  saidBy: "",
  saidAt: "",
  updatedAt: "2026-11-15",
  revision: "rev-1",
  links: [],
  color: "#2A92FE",
  content: `# ${name}`,
  body: `Testo di ${name}`,
});
const rpc = {
  memorySheets: {
    list: vi.fn(async () => ({ sheets: [sheet("primo"), sheet("secondo")], skipped: 0 })),
    read: vi.fn(async ({ path }: { path: string }) =>
      sheet(path.replace("legale/", "").replace(".md", "")),
    ),
  },
} as unknown as RpcClient;

const cleanups: (() => void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await act(cleanup);
  vi.unstubAllGlobals();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});
const seen: { address: string; back: () => void } = { address: "", back: () => {} };
function Probe() {
  const location = useLocation();
  const navigate = useNavigate();
  seen.address = location.pathname + location.search;
  seen.back = () => navigate(-1);
  return null;
}
async function open(entries: string[]) {
  // A phone: the list comes first, no sheet is opened by default.
  vi.stubGlobal("innerWidth", 393);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Probe />
        <Routes>
          <Route path="/app/legal" element={<p>chat</p>} />
          <Route
            path="/app/memory"
            element={<MemoryRoutePage rpc={rpc} onOpenNavigation={() => {}} />}
          />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await act(async () => {});
  return container;
}
const press = async (container: HTMLElement, label: string) => {
  const button = [...container.querySelectorAll("button")].find(
    (item) => item.textContent?.trim() === label,
  );
  if (!button) throw new Error(`Missing button: ${label}`);
  await act(async () => button.click());
  await act(async () => {});
};
const openSheet = (container: HTMLElement) =>
  container.querySelector(".memory-page")?.classList.contains("has-sheet");

it("gives the open sheet its own address, so Back returns to the list of sheets", async () => {
  const container = await open(["/app/legal", "/app/memory"]);
  expect(seen.address).toBe("/app/memory");
  expect(openSheet(container)).toBe(false);

  await press(container, "primo");
  expect(seen.address).toBe("/app/memory?sheet=legale%2Fprimo.md");
  expect(openSheet(container)).toBe(true);
  expect(container.textContent).toContain("Testo di primo");

  // The browser's Back: still in Memory, on the list. Before, it left Memory for the chat.
  await act(async () => seen.back());
  expect(seen.address).toBe("/app/memory");
  expect(openSheet(container)).toBe(false);
  expect(container.textContent).not.toContain("chat");
});

it("makes the page's own «Sheets» arrow the same step back, leaving no second copy of the list", async () => {
  const container = await open(["/app/legal", "/app/memory"]);
  await press(container, "primo");
  await press(container, "Sheets");
  expect(seen.address).toBe("/app/memory");
  // One more Back leaves Memory: the list is in the history once.
  await act(async () => seen.back());
  expect(seen.address).toBe("/app/legal");
});

it("opens the sheet named in the address, and closes it without leaving Memory", async () => {
  const container = await open(["/app/memory?sheet=legale%2Fsecondo.md"]);
  expect(openSheet(container)).toBe(true);
  expect(container.textContent).toContain("Testo di secondo");
  // Nothing behind this entry: the arrow shows the list in place rather than stepping out.
  await press(container, "Sheets");
  expect(seen.address).toBe("/app/memory");
  expect(openSheet(container)).toBe(false);
});
