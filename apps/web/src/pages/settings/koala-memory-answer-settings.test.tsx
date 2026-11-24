// @vitest-environment jsdom

import type { KoalaMemoryAnswerSwitchDto } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
    "message" in parts ? parts.message : parts.reduce((s, p, i) => s + p + (values[i] ?? ""), "");
  return {
    useLingui: () => ({ t, i18n: { locale: "it" } }),
    Trans: ({ children }: { children: import("react").ReactNode }) => children,
  };
});
vi.mock("@rakazo/ui-web", () => ({
  Switch: ({
    checked,
    disabled,
    onCheckedChange,
    id,
  }: {
    checked: boolean;
    disabled?: boolean;
    onCheckedChange: (value: boolean) => void;
    id: string;
  }) => (
    <input
      id={id}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(event) => onCheckedChange(event.target.checked)}
    />
  ),
}));
const api = vi.hoisted(() => ({
  status: { data: undefined as KoalaMemoryAnswerSwitchDto | undefined },
  set: vi.fn(),
  setQueryData: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => api.status,
  useQueryClient: () => ({ setQueryData: api.setQueryData }),
}));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaMemory: {
      answerSwitch: { queryOptions: () => ({}), queryKey: () => ["memory-answer"] },
    },
  }),
}));
vi.mock("../../lib/query/space-rpc", () => ({
  useSpaceRpc: () => ({ koalaMemory: { setAnswerSwitch: api.set } }),
}));

const { KoalaMemoryAnswerSettings } = await import("./koala-memory-answer-settings");

const cleanups: (() => void)[] = [];
beforeEach(() => {
  api.set.mockReset();
  api.setQueryData.mockReset();
});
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
  await act(async () => root.render(<KoalaMemoryAnswerSettings />));
  return container;
}
const box = (container: HTMLElement) => container.querySelector("input") as HTMLInputElement;

it("shows nothing where the installation cannot answer, or to who is not an administrator", async () => {
  api.status = { data: undefined };
  expect((await render()).textContent).toBe("");
  api.status = { data: { available: false, enabled: false, canManage: true } };
  expect((await render()).textContent).toBe("");
  api.status = { data: { available: true, enabled: true, canManage: false } };
  expect((await render()).textContent).toBe("");
});

it("is off until an administrator turns it on, and says it is experimental", async () => {
  api.status = { data: { available: true, enabled: false, canManage: true } };
  const container = await render();
  expect(box(container).checked).toBe(false);
  expect(container.textContent).toContain("(experimental)");
  expect(container.textContent).toContain("check the sources");
});

it("saves the change and shows what the server answered", async () => {
  api.status = { data: { available: true, enabled: false, canManage: true } };
  const saved = { available: true, enabled: true, canManage: true };
  api.set.mockResolvedValue(saved);
  const container = await render();
  await act(async () => box(container).click());
  expect(api.set).toHaveBeenCalledWith({ enabled: true });
  expect(api.setQueryData).toHaveBeenCalledWith(["memory-answer"], saved);
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it("says so when the change is refused", async () => {
  api.status = { data: { available: true, enabled: false, canManage: true } };
  api.set.mockRejectedValue(new Error("no"));
  const container = await render();
  await act(async () => box(container).click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Could not change the written answer",
  );
});
