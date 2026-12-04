// @vitest-environment jsdom

import type { KoalaKeeperStatus } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((s, p, i) => s + p + (values[i] ?? ""), "");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children: import("react").ReactNode }) => children,
    Plural: ({ value, one, other }: { value: number; one: string; other: string }) =>
      (value === 1 ? one : other).replace("#", String(value)),
  };
});
vi.mock("@rakazo/ui-web", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@rakazo/ui-web")>()),
  Switch: ({
    checked,
    onCheckedChange,
    id,
  }: {
    checked: boolean;
    onCheckedChange: (value: boolean) => void;
    id: string;
  }) => (
    <input
      id={id}
      type="checkbox"
      checked={checked}
      onChange={(event) => onCheckedChange(event.target.checked)}
    />
  ),
}));
const api = vi.hoisted(() => ({
  status: { data: undefined as KoalaKeeperStatus | undefined },
  setEnabled: vi.fn(),
  setCleaning: vi.fn(),
  startPreview: vi.fn(),
  setQueryData: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => api.status,
  useQueryClient: () => ({ setQueryData: api.setQueryData }),
}));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    memoryKeeper: { status: { queryOptions: () => ({}), queryKey: () => ["status"] } },
  }),
}));
vi.mock("../../lib/query/space-rpc", () => ({
  useSpaceRpc: () => ({
    memoryKeeper: {
      setEnabled: api.setEnabled,
      setCleaning: api.setCleaning,
      startPreview: api.startPreview,
    },
  }),
}));

const { KoalaMemoryKeeperSettings } = await import("./koala-memory-keeper-settings");

const cleanups: (() => void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await act(cleanup);
});
async function render() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  await act(async () => root.render(<KoalaMemoryKeeperSettings />));
  return container;
}
const status = (changes: Partial<KoalaKeeperStatus> = {}): KoalaKeeperStatus => ({
  available: true,
  enabled: false,
  cleaning: false,
  canManage: true,
  lastRun: null,
  lastPreview: null,
  ...changes,
});

it("shows the switch only to the owner and administrators, where there is a memory", async () => {
  api.status = { data: status({ canManage: false }) };
  expect((await render()).textContent).toBe("");
  api.status = { data: status({ available: false }) };
  expect((await render()).textContent).toBe("");
  api.status = { data: status() };
  const container = await render();
  expect(container.textContent).toContain("Memory keeper");
  expect(container.textContent).not.toContain("never deletes anything");
  const [keeper, cleaning] = [...container.querySelectorAll("input")] as HTMLInputElement[];
  api.setEnabled.mockResolvedValueOnce(status({ enabled: true }));
  await act(async () => keeper!.click());
  expect(api.setEnabled).toHaveBeenCalledWith({ enabled: true });
  expect(api.setQueryData).toHaveBeenCalledWith(["status"], status({ enabled: true }));
  // Memoria pulita: the cleaning has its own switch, off until a person turns it on. It says
  // what it removes, that every cleaning can be brought back, and that nothing starts by itself.
  expect(cleaning!.checked).toBe(false);
  expect(container.textContent).toContain("Keep the memory clean");
  expect(container.textContent).toContain(
    "removes duplicates and entries replaced by a newer value",
  );
  expect(container.textContent).toContain("Every cleaning can be brought back");
  expect(container.textContent).toContain("Nothing is cleaned until you turn this on");
  api.setCleaning.mockResolvedValueOnce(status({ enabled: true, cleaning: true }));
  await act(async () => cleaning!.click());
  expect(api.setCleaning).toHaveBeenCalledWith({ enabled: true });
  expect(api.setEnabled).toHaveBeenCalledTimes(1);
  expect(api.setQueryData).toHaveBeenLastCalledWith(
    ["status"],
    status({ enabled: true, cleaning: true }),
  );
});

it("reads the register of the last run: what it looked at, fixed and asked", async () => {
  api.status = {
    data: status({
      enabled: true,
      lastRun: {
        id: "run-1",
        kind: "nightly",
        runDate: "2026-11-19",
        status: "finished",
        exit: "no_progress",
        reason: null,
        rounds: 2,
        modelCalls: 3,
        model: "local/custode",
        looked: ["a.md", "b.md"],
        fixed: [{ kind: "link_moved", path: "a.md", target: "legale/limiti" }],
        asked: [{ kind: "orphan", path: "b.md" }],
        broken: [],
        gatewayDecisions: 3,
        startedAt: "2026-11-19T02:05:00Z",
        finishedAt: "2026-11-19T02:06:00Z",
      },
    }),
  };
  const text = (await render()).textContent;
  expect(text).toContain("stopped after two rounds without improvement");
  expect(text).toContain("2 sheets looked at");
  expect(text).toContain("1 fix made");
  expect(text).toContain("1 question asked");
  expect(text).toContain("3 model calls through Koala Gateway");
  expect(text).toContain("link to a moved sheet: a.md → legale/limiti");
});

it("asks for a read-only preview and shows its counts for each agent, never a word", async () => {
  api.status = { data: status({ enabled: true }) };
  const container = await render();
  const preview = {
    id: "run-9",
    reason: null,
    modelCalls: 0,
    model: null,
    startedAt: "2026-11-23T10:00:00Z",
    finishedAt: null,
    rows: [],
  };
  const requested = status({ enabled: true, lastPreview: { ...preview, status: "requested" } });
  api.startPreview.mockResolvedValueOnce(requested);
  const start = [...container.querySelectorAll("button")].find((item) =>
    item.textContent?.includes("Preview the cleaning"),
  )!;
  expect(container.textContent).toContain("It changes nothing.");
  await act(async () => start.click());
  expect(api.startPreview).toHaveBeenCalledTimes(1);
  expect(api.setQueryData).toHaveBeenLastCalledWith(["status"], requested);
  // While one waits or runs the button rests and the screen says so.
  api.status = { data: requested };
  const waiting = await render();
  expect(waiting.textContent).toContain("Preview in progress");
  expect(
    [...waiting.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Preview the cleaning"),
    )!.disabled,
  ).toBe(true);
  api.status = {
    data: status({
      enabled: true,
      lastPreview: {
        ...preview,
        status: "finished",
        modelCalls: 4,
        model: "local/custode",
        finishedAt: "2026-11-23T10:03:00Z",
        rows: [
          {
            botId: "bot-1",
            botName: "Luca",
            documents: 2,
            bytes: 19800,
            entries: 23,
            removable: 7,
            duplicates: 4,
            superseded: 3,
            questions: 2,
            rewritable: 5,
            bytesAfter: 9100,
            incomplete: 0,
          },
          {
            botId: null,
            botName: null,
            documents: 1,
            bytes: 400,
            entries: 3,
            removable: 0,
            duplicates: 0,
            superseded: 0,
            questions: 0,
            rewritable: 0,
            bytesAfter: 400,
            incomplete: 0,
          },
        ],
      },
    }),
  };
  const done = await render();
  const rows = [...done.querySelectorAll("tbody tr")].map((row) =>
    [...row.querySelectorAll("td")].map((cell) => cell.textContent),
  );
  expect(rows).toEqual([
    ["Luca", "2", "19,800", "9,100", "23", "7", "4", "3", "2"],
    ["Common memory", "1", "400", "400", "3", "0", "0", "0", "0"],
  ]);
});
