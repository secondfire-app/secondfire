// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { RpcClient } from "../../lib/query/rpc";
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
const device = vi.hoisted(() => ({ mobile: true }));
vi.mock("@rakazo/ui-web/hooks/use-mobile", () => ({ useIsMobile: () => device.mobile }));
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
    read: vi.fn(async ({ path }: { path: string }) => {
      const name = path.replace("legale/", "").replace(".md", "");
      // A sheet that was deleted, or an old address: the service does not find it.
      if (name !== "primo" && name !== "secondo") throw { code: "NOT_FOUND" };
      return sheet(name);
    }),
  },
} as unknown as RpcClient;

const cleanups: (() => void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await act(cleanup);
  vi.unstubAllGlobals();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});
const seen: { address: string; back: () => void; go: (to: string) => void } = {
  address: "",
  back: () => {},
  go: () => {},
};
function Probe() {
  const location = useLocation();
  const navigate = useNavigate();
  seen.address = location.pathname + location.search;
  seen.back = () => navigate(-1);
  seen.go = (to) => navigate(to);
  return null;
}
async function open(entries: string[], width = 393) {
  // A phone: the list comes first, no sheet is opened by default.
  vi.stubGlobal("innerWidth", width);
  device.mobile = width < 768;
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

it("on a phone draws the open sheet's way back as the round «<» key of the other pages", async () => {
  const container = await open(["/app/memory?sheet=legale%2Fsecondo.md"]);
  const back = container.querySelector<HTMLButtonElement>(".memory-back");
  expect(back?.dataset.koalaGlass).toBe("round");
  // The name stays for screen readers; the key shows the arrow alone.
  expect(back?.querySelector(".sr-only")?.textContent).toBe("Sheets");
});

const READ_ERRORS = ["Memory not found.", "Could not load or save the sheet. Try again."];
const noReadError = (container: HTMLElement) => {
  for (const message of READ_ERRORS) expect(container.textContent).not.toContain(message);
};

it("on a wide screen opens the first sheet when Memory is entered again from the sidebar", async () => {
  const container = await open(["/app/legal", "/app/memory?sheet=legale%2Fsecondo.md"], 1280);
  expect(container.textContent).toContain("Testo di secondo");
  // The sidebar's Memory row leads to the bare address, with the list already loaded.
  await act(async () => seen.go("/app/memory"));
  await act(async () => {});
  expect(seen.address).toBe("/app/memory?sheet=legale%2Fprimo.md");
  expect(container.textContent).toContain("Testo di primo");
  // The address was replaced, not pushed: one Back is the sheet read before, the next leaves Memory.
  await act(async () => seen.back());
  expect(seen.address).toBe("/app/memory?sheet=legale%2Fsecondo.md");
  await act(async () => seen.back());
  expect(seen.address).toBe("/app/legal");
});

it("on a wide screen falls back to the first sheet when the address names one that is gone", async () => {
  const container = await open(["/app/legal", "/app/memory?sheet=legale%2Fcancellato.md"], 1280);
  await act(async () => {});
  expect(seen.address).toBe("/app/memory?sheet=legale%2Fprimo.md");
  expect(container.textContent).toContain("Testo di primo");
  noReadError(container);
  await act(async () => seen.back());
  expect(seen.address).toBe("/app/legal");
});

it("on a phone returns to the list when the address names a sheet that is gone", async () => {
  const container = await open(["/app/legal", "/app/memory?sheet=legale%2Fcancellato.md"]);
  await act(async () => {});
  expect(seen.address).toBe("/app/memory");
  expect(openSheet(container)).toBe(false);
  noReadError(container);
  await act(async () => seen.back());
  expect(seen.address).toBe("/app/legal");
});
