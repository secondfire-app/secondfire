// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ConsultantGate } from "./ConsultantShell";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useQuery: query, useQueryClient: vi.fn() }));
vi.mock("../../lib/query/rpc", () => ({ rpc: { consultant: { status: vi.fn() } } }));
vi.mock("../../lib/auth/auth", () => ({ authClient: { signOut: vi.fn() } }));
vi.mock("../../lib/pages/pages", () => ({ usePageDocument: vi.fn() }));
vi.mock("../../lib/query/query", () => ({
  QueryUserProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../components/pages/PageFrame", () => ({ PageFrame: () => null }));
vi.mock("@rakazo/ui-web", () => ({ LogoAvatar: () => null, BotAvatar: () => null }));
vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<object>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
afterEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
});
it("keeps the ordinary application and its mounted DOM after a cached status refetch fails", async () => {
  query.mockReturnValue({ data: { consultant: false }, isError: false });
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const app = (
    <ConsultantGate user={{ id: "ordinary" }}>
      <input defaultValue="unsaved work" />
    </ConsultantGate>
  );
  await act(async () => root.render(app));
  const input = document.querySelector("input");
  query.mockReturnValue({ data: { consultant: false }, isError: true });
  await act(async () =>
    root.render(
      <ConsultantGate user={{ id: "ordinary" }}>
        <input defaultValue="unsaved work" />
      </ConsultantGate>,
    ),
  );
  expect(document.querySelector("input")).toBe(input);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(query.mock.calls.at(-1)?.[0]).toMatchObject({ refetchOnReconnect: false });
  await act(async () => root.unmount());
});
it("shows an initial lookup failure only when no decision is cached", async () => {
  query.mockReturnValue({ data: undefined, isError: true });
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(
      <ConsultantGate user={{ id: "ordinary" }}>
        <span>Application</span>
      </ConsultantGate>,
    ),
  );
  expect(document.querySelector('[role="alert"]')).not.toBeNull();
  expect(document.body.textContent).not.toContain("Application");
  await act(async () => root.unmount());
});
