// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { RpcClient } from "../../lib/query/rpc";
import { MemoryPage } from "./MemoryPage";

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

const device = vi.hoisted(() => ({ mobile: false }));
vi.mock("@rakazo/ui-web/hooks/use-mobile", () => ({ useIsMobile: () => device.mobile }));
vi.mock("./MemoryMap", () => ({ MemoryMap: () => <section aria-label="Map of memory sheets" /> }));
const sheet = {
  path: "legale/primo.md",
  folder: "legale",
  agentName: "Legale",
  title: "Primo",
  description: "Descrizione",
  saidBy: "Marta",
  saidAt: "2026-11-15",
  updatedAt: "2026-11-15",
  revision: "rev-1",
  links: [],
  color: "#2A92FE",
  content: "# Primo\n\nDescrizione\n\nTesto",
  body: "Testo <script>alert(1)</script> [male](javascript:alert(1))",
};
const cleanups: (() => void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await act(cleanup);
});
async function render(
  empty = false,
  failSave: false | string = false,
  skipped = 0,
  atRoot = false,
) {
  const write = vi.fn(async () => {
    if (failSave) throw { code: failSave };
    return sheet;
  });
  const rpc = {
    memorySheets: {
      list: vi.fn(async () => ({
        sheets: empty
          ? []
          : [
              {
                ...sheet,
                folder: atRoot ? "" : sheet.folder,
                agentName: atRoot ? "" : sheet.agentName,
              },
            ],
        skipped,
      })),
      read: vi.fn(async () => ({
        ...sheet,
        folder: atRoot ? "" : sheet.folder,
        agentName: atRoot ? "" : sheet.agentName,
      })),
      write,
    },
  } as unknown as RpcClient;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  await act(async () => {
    root.render(<MemoryPage rpc={rpc} onOpenNavigation={() => {}} />);
  });
  return { container, write };
}
async function click(container: HTMLElement, label: string) {
  const button = [...container.querySelectorAll("button")].find(
    (element) => element.textContent === label,
  );
  expect(button).toBeDefined();
  await act(async () => button!.click());
}
it("renders no executable HTML or script links from a sheet", async () => {
  const { container } = await render();
  expect(container.querySelector("script")).toBeNull();
  expect(container.querySelector('[href^="javascript:"]')).toBeNull();
  expect(container.textContent).toContain("Primo");
});
it("preserves the editable draft and reports a save conflict without overwriting", async () => {
  const { container, write } = await render(false, "CONFLICT");
  await click(container, "Edit");
  const area = container.querySelector("textarea")!;
  expect(area.value).toBe(sheet.content);
  await click(container, "Save");
  expect(write).toHaveBeenCalledWith({
    path: sheet.path,
    content: sheet.content,
    expectedRevision: "rev-1",
  });
  expect(container.querySelector("textarea")?.value).toBe(sheet.content);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("changed");
});
it("opens the first-sheet editor inline from the empty state", async () => {
  const { container } = await render(true);
  await click(container, "Write the first sheet");
  expect(container.querySelector("textarea")).not.toBeNull();
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(container.querySelector('input[name="memory-path"]')).not.toBeNull();
});

it("shows a discreet count for skipped sheets while keeping healthy sheets readable", async () => {
  const { container } = await render(false, false, 2);
  expect(container.querySelector('[role="status"]')?.textContent).toContain(
    "2 sheets could not be read",
  );
  expect(container.querySelector(".memory-reader")?.textContent).toContain("Primo");
});
it("keeps the draft and distinguishes another writer from a content conflict", async () => {
  const { container } = await render(false, "MEMORY_BUSY");
  await click(container, "Edit");
  await click(container, "Save");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Someone else is saving",
  );
  expect(container.querySelector("textarea")?.value).toBe(sheet.content);
});
it("names root sheets Unfiled and translates the path placeholder", async () => {
  const { container } = await render(false, false, 0, true);
  expect(container.querySelector(".memory-folder")?.textContent).toContain("Unfiled");
  await click(container, "New sheet");
  expect(container.querySelector<HTMLInputElement>('input[name="memory-path"]')?.placeholder).toBe(
    "agent/new-sheet.md",
  );
});

it("shows the map on phones and retains the empty-state editor", async () => {
  device.mobile = true;
  try {
    const { container } = await render();
    await click(container, "Map");
    expect(container.querySelector('[aria-label="Map of memory sheets"]')).not.toBeNull();
    const { container: empty } = await render(true);
    await click(empty, "Write the first sheet");
    expect(empty.querySelector("textarea")).not.toBeNull();
  } finally {
    device.mobile = false;
  }
});

it("keeps a closed desktop map detail closed and selects a sheet when returning to Sheets", async () => {
  const { container } = await render();
  await click(container, "Map");
  expect(container.querySelector(".memory-detail")).not.toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>(".memory-close")!.click());
  expect(container.querySelector(".memory-detail")).toBeNull();
  await click(container, "Sheets");
  expect(container.querySelector(".memory-reader")?.textContent).toContain("Primo");
});
