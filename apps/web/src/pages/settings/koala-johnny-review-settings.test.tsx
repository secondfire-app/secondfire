// @vitest-environment jsdom

import type { KoalaJohnnyReviewSettingDto } from "@rakazo/contracts";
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
  status: { data: undefined as KoalaJohnnyReviewSettingDto | undefined },
  set: vi.fn(),
  check: vi.fn(),
  setQueryData: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => api.status,
  useQueryClient: () => ({ setQueryData: api.setQueryData, invalidateQueries: api.invalidate }),
}));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaJohnnyReview: { get: { queryOptions: () => ({}), queryKey: () => ["johnny-review"] } },
  }),
}));
vi.mock("../../lib/query/space-rpc", () => ({
  useSpaceRpc: () => ({ koalaJohnnyReview: { set: api.set, check: api.check } }),
}));

const { KoalaJohnnyReviewSettings } = await import("./koala-johnny-review-settings");

const cleanups: (() => void)[] = [];
beforeEach(() => {
  api.set.mockReset();
  api.check.mockReset();
  api.setQueryData.mockReset();
  api.invalidate.mockReset();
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
  await act(async () => root.render(<KoalaJohnnyReviewSettings />));
  return container;
}
const box = (container: HTMLElement) => container.querySelector("input") as HTMLInputElement;
const checkNow = (container: HTMLElement) =>
  container.querySelector('[data-testid="koala-johnny-check-now"]') as HTMLButtonElement | null;
const on = { available: true, enabled: true, canManage: true, lastCheck: null, nextCheckAt: null };

it("shows nothing where the installation has no Johnny who could read", async () => {
  api.status = { data: { available: false, enabled: false, canManage: true } };
  expect((await render()).textContent).toBe("");
  api.status = { data: undefined };
  expect((await render()).textContent).toBe("");
});

it("says what Johnny reads, and that it is off until an administrator turns it on", async () => {
  api.status = { data: { available: true, enabled: false, canManage: true } };
  const container = await render();
  expect(container.textContent).toContain("Johnny reads the chats to find errors (experimental)");
  expect(container.textContent).toContain("private ones too, in read only");
  expect(container.textContent).toContain("every chat says so");
  expect(box(container).checked).toBe(false);
  api.set.mockResolvedValueOnce({ available: true, enabled: true, canManage: true });
  await act(async () => box(container).click());
  expect(api.set).toHaveBeenCalledWith({ enabled: true });
  expect(api.setQueryData).toHaveBeenCalledWith(["johnny-review"], {
    available: true,
    enabled: true,
    canManage: true,
  });
});

it("shows the switch to everyone else without letting them change it", async () => {
  api.status = { data: { available: true, enabled: true, canManage: false } };
  const container = await render();
  expect(box(container).checked).toBe(true);
  expect(box(container).disabled).toBe(true);
  expect(container.textContent).toContain("Only an administrator can change it.");
});

it("says so when the change is not saved", async () => {
  api.status = { data: { available: true, enabled: false, canManage: true } };
  const container = await render();
  api.set.mockRejectedValueOnce(new Error("offline"));
  await act(async () => box(container).click());
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "Could not change Johnny's reading. Try again.",
  );
});

it("lets an administrator have Johnny check now, and shows the last check", async () => {
  api.status = { data: on };
  const container = await render();
  expect(container.textContent).toContain("No check yet.");
  const running = {
    ...on,
    lastCheck: {
      status: "running" as const,
      at: "2026-11-21T09:40:00.000Z",
      source: "button" as const,
    },
    nextCheckAt: "2026-11-21T09:55:00.000Z",
  };
  api.check.mockResolvedValueOnce(running);
  await act(async () => checkNow(container)?.click());
  expect(api.check).toHaveBeenCalledTimes(1);
  expect(api.setQueryData).toHaveBeenCalledWith(["johnny-review"], running);
  expect(container.querySelector('[role="status"]')?.textContent).toContain(
    "Johnny is checking the chats now",
  );
  api.status = { data: running };
  const again = await render();
  expect(again.querySelector('[data-testid="koala-johnny-last-check"]')?.textContent).toMatch(
    /^Last check: .+ · in progress$/,
  );
});

it("says from when a new check can be asked, within the 15 minutes", async () => {
  const { ORPCError } = await import("@orpc/client");
  api.status = { data: on };
  const container = await render();
  api.check.mockRejectedValueOnce(
    new ORPCError("TOO_MANY_REQUESTS", {
      status: 429,
      data: { nextAt: "2026-11-21T09:55:00.000Z" },
    }),
  );
  await act(async () => checkNow(container)?.click());
  expect(container.querySelector('[role="status"]')?.textContent).toMatch(
    /^Johnny checked less than 15 minutes ago\. You can ask again from \d{2}[:.]\d{2}\.$/,
  );
  expect(api.invalidate).toHaveBeenCalled();
});

it("keeps the button for administrators, and shows everyone the last check", async () => {
  api.status = {
    data: {
      ...on,
      canManage: false,
      lastCheck: { status: "done", at: "2026-11-21T06:00:00.000Z", source: "daily" },
    },
  };
  const container = await render();
  expect(checkNow(container)).toBeNull();
  expect(container.querySelector('[data-testid="koala-johnny-last-check"]')?.textContent).toMatch(
    /· done$/,
  );
});
