// @vitest-environment jsdom
import type { KoalaDocumentLevelDto } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({
  koalaDataLevels: { change: vi.fn(async () => ({})) },
}));

vi.mock("@lingui/react/macro", async (original) => {
  const { useLingui } = await original<typeof import("@lingui/react/macro")>();
  return { useLingui, Trans: ({ children }: { children: import("react").ReactNode }) => children };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@rakazo/ui-web", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
  // The app's menu, as a plain select: what matters here is the value and the choices.
  OptionSelect: (props: {
    value: string;
    options: Array<{ value: string; label: string }>;
    onValueChange: (value: string) => void;
    disabled?: boolean;
    "aria-label"?: string;
  }) => (
    <select
      aria-label={props["aria-label"]}
      value={props.value}
      disabled={props.disabled}
      onChange={(event) => props.onValueChange(event.target.value)}
    >
      {props.options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));
vi.mock("../../lib/query/space-rpc", () => ({ useSpaceRpc: () => rpc }));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({ koalaDataLevels: { key: () => ["koalaDataLevels"] } }),
}));

const { KoalaDocumentLevelView } = await import("./koala-document-level");

let root: ReturnType<typeof createRoot> | undefined;
let container: HTMLDivElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.clearAllMocks();
});

function render(level: KoalaDocumentLevelDto) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <QueryClientProvider client={new QueryClient()}>
        <KoalaDocumentLevelView level={level} />
      </QueryClientProvider>,
    ),
  );
  return container;
}

const level = (overrides: Partial<KoalaDocumentLevelDto> = {}): KoalaDocumentLevelDto => ({
  artifactId: "file-1",
  level: "riservato",
  chosen: true,
  canChange: true,
  events: [
    {
      fromLevel: "privato",
      toLevel: "riservato",
      actorName: "Anna Inventata",
      createdAt: "2026-11-20T09:32:00.000Z",
    },
    {
      fromLevel: null,
      toLevel: "privato",
      actorName: "Anna Inventata",
      createdAt: "2026-11-20T09:30:00.000Z",
    },
  ],
  ...overrides,
});

it("shows the level, who chose and changed it, and lets the uploader change it", async () => {
  const view = render(level());
  const menu = view.querySelector("select")!;
  expect(menu.value).toBe("riservato");
  expect([...menu.options].map((option) => option.value)).toEqual([
    "pubblico",
    "privato",
    "riservato",
  ]);
  expect(view.textContent).toContain("Anna Inventata");
  expect(view.querySelectorAll("li")).toHaveLength(2);
  await act(async () => {
    menu.value = "pubblico";
    menu.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(rpc.koalaDataLevels.change).toHaveBeenCalledWith({
    artifactId: "file-1",
    level: "pubblico",
  });
});

it("shows the level without a menu to whoever may not change it", () => {
  const view = render(level({ canChange: false }));
  expect(view.querySelector("select")).toBeNull();
  expect(view.querySelector('[data-testid="koala-document-level"]')?.textContent).toContain(
    "Confidential",
  );
});

it("says a document nobody labelled is Private", () => {
  const view = render(level({ level: "privato", chosen: false, canChange: false, events: [] }));
  expect(view.textContent).toContain("Private");
  expect(view.textContent).toContain("Nobody chose it");
  expect(view.querySelectorAll("li")).toHaveLength(0);
});
