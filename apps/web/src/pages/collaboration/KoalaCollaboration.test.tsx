// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { KoalaCollaboration } from "./KoalaCollaboration";

const sidebar = vi.hoisted(() => ({ state: "expanded", isMobile: true }));
vi.mock("@lingui/react/macro", async (original) => {
  const { useLingui } = await original<typeof import("@lingui/react/macro")>();
  return { useLingui, Trans: ({ children }: { children: import("react").ReactNode }) => children };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@rakazo/ui-web", () => ({
  Button: (props: import("react").ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
  BotAvatar: () => <span />,
  toast: { success: vi.fn(), error: vi.fn() },
  useSidebar: () => sidebar,
}));
vi.mock("../../lib/query/space-rpc", () => ({ useSpaceRpc: () => ({}) }));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaApprovals: {
      key: () => ["koalaApprovals"],
      pending: {
        queryOptions: () => ({
          queryKey: ["koalaApprovals", "pending"],
          queryFn: async () => ({ requests: [{ id: "a" }, { id: "b" }, { id: "c" }] }),
        }),
      },
    },
  }),
}));

let host: HTMLDivElement;
afterEach(() => host?.remove());

it("is one tap from the phone's menu, with the number of requests waiting", async () => {
  host = document.createElement("div");
  document.body.append(host);
  const navigate = vi.fn();
  const close = vi.fn();
  const client = new QueryClient();
  await act(async () =>
    createRoot(host).render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <KoalaCollaboration card navigate={navigate} setMobileSidebarOpen={close} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    await client.refetchQueries();
  });
  const button = host.querySelector('[data-testid="sidebar-approvals"]') as HTMLButtonElement;
  expect(button.textContent).toContain("Approvals");
  // Query completion can precede its batched notification to the component.
  await vi.waitFor(() => expect(button.textContent).toContain("3"));
  expect(button.getAttribute("aria-label")).toBe("Approvals, 3 waiting");
  await act(async () => button.click());
  expect(close).toHaveBeenCalledWith(false);
  expect(navigate).toHaveBeenCalledWith("/app/approvals");
});
