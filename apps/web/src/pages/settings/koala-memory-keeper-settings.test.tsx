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
vi.mock("@rakazo/ui-web", () => ({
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
  useSpaceRpc: () => ({ memoryKeeper: { setEnabled: api.setEnabled } }),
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
  canManage: true,
  lastRun: null,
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
  expect(container.textContent).toContain("never deletes anything");
  api.setEnabled.mockResolvedValueOnce(status({ enabled: true }));
  await act(async () => (container.querySelector("input") as HTMLInputElement).click());
  expect(api.setEnabled).toHaveBeenCalledWith({ enabled: true });
  expect(api.setQueryData).toHaveBeenCalledWith(["status"], status({ enabled: true }));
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
