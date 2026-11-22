// @vitest-environment jsdom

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
  Button: ({
    children,
    onClick,
    disabled,
    ...rest
  }: {
    children: import("react").ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    "data-testid"?: string;
  }) => (
    <button type="button" data-testid={rest["data-testid"]} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  ),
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
  setting: { data: undefined as { autoAttach: boolean; canEdit: boolean } | undefined },
  set: vi.fn(),
  setQueryData: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => api.setting,
  useQueryClient: () => ({ setQueryData: api.setQueryData }),
}));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaResultFiles: { get: { queryOptions: () => ({}), queryKey: () => ["result-files"] } },
  }),
}));
vi.mock("../../lib/query/space-rpc", () => ({
  useSpaceRpc: () => ({ koalaResultFiles: { set: api.set } }),
}));

const { KoalaResultFilesSettings } = await import("./koala-result-files-settings");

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
  await act(async () => root.render(<KoalaResultFilesSettings />));
  return container;
}
const box = (container: HTMLElement) => container.querySelector("input") as HTMLInputElement;

it("shows nothing until the setting is read", async () => {
  api.setting = { data: undefined };
  expect((await render()).textContent).toBe("");
});

it("is on at first, says what goes to the chat, and an administrator turns it off", async () => {
  api.setting = { data: { autoAttach: true, canEdit: true } };
  const container = await render();
  expect(container.textContent).toContain("Attach result files automatically");
  expect(container.textContent).toContain("at most");
  expect(container.textContent).toContain("Code and working files stay on the agent's computer.");
  expect(box(container).checked).toBe(true);
  api.set.mockResolvedValueOnce({ autoAttach: false, canEdit: true });
  await act(async () => box(container).click());
  expect(api.set).toHaveBeenCalledWith({ autoAttach: false });
  expect(api.setQueryData).toHaveBeenCalledWith(["result-files"], {
    autoAttach: false,
    canEdit: true,
  });
});

it("shows the switch to everyone else without letting them change it", async () => {
  api.setting = { data: { autoAttach: true, canEdit: false } };
  const container = await render();
  expect(box(container).checked).toBe(true);
  expect(box(container).disabled).toBe(true);
  expect(container.textContent).toContain("Only an administrator can change it.");
});

it("says so when the change is not saved", async () => {
  api.setting = { data: { autoAttach: true, canEdit: true } };
  const container = await render();
  api.set.mockRejectedValueOnce(new Error("offline"));
  await act(async () => box(container).click());
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "Could not change this setting. Try again.",
  );
});
