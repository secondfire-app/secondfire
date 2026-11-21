// @vitest-environment jsdom

import type { KoalaWebReadingDto } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((s, p, i) => s + p + (values[i] ?? ""), "");
  return {
    useLingui: () => ({ t }),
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
  status: { data: undefined as KoalaWebReadingDto | undefined },
  set: vi.fn(),
  setQueryData: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => api.status,
  useQueryClient: () => ({ setQueryData: api.setQueryData }),
}));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaWebReading: { get: { queryOptions: () => ({}), queryKey: () => ["web-reading"] } },
  }),
}));
vi.mock("../../lib/query/space-rpc", () => ({
  useSpaceRpc: () => ({ koalaWebReading: { set: api.set } }),
}));

const { KoalaWebReadingSettings } = await import("./koala-web-reading-settings");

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
  await act(async () => root.render(<KoalaWebReadingSettings />));
  return container;
}
const box = (container: HTMLElement) => container.querySelector("input") as HTMLInputElement;

it("shows nothing until the space's switch is read", async () => {
  api.status = { data: undefined };
  expect((await render()).textContent).toBe("");
});

it("explains the switch and the question that remains", async () => {
  api.status = { data: { readAllSites: false, canManage: true } };
  const text = (await render()).textContent;
  expect(text).toContain("Always allow reading websites");
  expect(text).toContain("Agents can open and read any site without asking.");
  expect(text).toContain(
    "A question remains only when an agent, after reading an email or a page, wants to open an address that contains data.",
  );
});

it("lets an administrator turn it on for the space", async () => {
  api.status = { data: { readAllSites: false, canManage: true } };
  const container = await render();
  expect(box(container).checked).toBe(false);
  expect(box(container).disabled).toBe(false);
  api.set.mockResolvedValueOnce({ readAllSites: true, canManage: true });
  await act(async () => box(container).click());
  expect(api.set).toHaveBeenCalledWith({ readAllSites: true });
  expect(api.setQueryData).toHaveBeenCalledWith(["web-reading"], {
    readAllSites: true,
    canManage: true,
  });
});

it("shows the switch to everyone else without letting them change it", async () => {
  api.status = { data: { readAllSites: true, canManage: false } };
  const container = await render();
  expect(box(container).checked).toBe(true);
  expect(box(container).disabled).toBe(true);
  expect(container.textContent).toContain("Only an administrator can change it.");
});

it("says so when the change is not saved", async () => {
  api.status = { data: { readAllSites: false, canManage: true } };
  const container = await render();
  api.set.mockRejectedValueOnce(new Error("offline"));
  await act(async () => box(container).click());
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "Could not change website reading. Try again.",
  );
  expect(api.setQueryData).not.toHaveBeenCalled();
});
