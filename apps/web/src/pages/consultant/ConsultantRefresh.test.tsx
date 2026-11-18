// @vitest-environment jsdom
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ConsultantShell } from "./ConsultantShell";

const rpc = vi.hoisted(() => ({
  companies: vi.fn(async () => [{ spaceId: "company", name: "Invented company" }]),
  profile: vi.fn(async () => ({
    name: "Giulia",
    email: "giulia@example.test",
    firm: "Firm",
    profession: "Advisor",
  })),
  documents: vi.fn(async () => [
    {
      pageId: "page",
      title: "Invented document",
      author: { name: "Marta", color: null },
      updatedAt: "2026-11-15T12:00:00Z",
      occurredAt: "2026-11-15T12:00:00Z",
      sharedBy: "Marta",
      newComments: 0,
      changed: false,
    },
  ]),
  document: vi.fn(async () => ({
    title: "Invented document",
    code: "compiled",
    version: 1,
    updatedAt: "2026-11-15T12:00:00Z",
  })),
  comments: vi.fn(async () => ({ comments: [], version: 1, through: "2026-11-15T12:00:00Z" })),
  markRead: vi.fn(async () => ({})),
}));
vi.mock("../../lib/query/rpc", () => ({ rpc: { consultant: rpc } }));
vi.mock("../../lib/auth/auth", () => ({ authClient: {} }));
vi.mock("../../lib/pages/pages", () => ({ usePageDocument: () => ({ document: null }) }));
vi.mock("../../lib/query/query", () => ({
  QueryUserProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../components/pages/PageFrame", () => ({ PageFrame: () => null }));
vi.mock("@rakazo/ui-web", () => ({
  LogoAvatar: () => null,
  BotAvatar: () => null,
  Spinner: () => null,
}));
vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<object>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

it("refreshes lists on focus and polls only an open visible document every sixty seconds", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  focusManager.setFocused(true);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <ConsultantShell userId="consultant" />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(rpc.companies).toHaveBeenCalledOnce();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(rpc.companies).toHaveBeenCalledOnce();
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(rpc.companies).toHaveBeenCalledTimes(2);
    await act(async () =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent?.includes("Invented document"))
        ?.click(),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(rpc.document).toHaveBeenCalledOnce();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(rpc.document).toHaveBeenCalledOnce();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(rpc.document).toHaveBeenCalledTimes(2);
    await act(async () => {
      focusManager.setFocused(false);
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(rpc.document).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    focusManager.setFocused(undefined);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
