// @vitest-environment jsdom
import { flush } from "@rakazo/core/test-async";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

interface SessionState {
  isPending: boolean;
  data: { user: { id: string } } | null;
  error: { status: number } | null;
}

const fake = vi.hoisted(() => ({
  session: null as SessionState | null,
  consultantStatus: vi.fn(async () => ({ consultant: false })),
}));
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));
vi.mock("./lib/bootstrap", () => ({
  getMemorySheetsEnabled: () => false,
  getLabs: () => [],
  subscribeLabs: () => () => {},
}));
vi.mock("./lib/auth/auth", () => ({
  authClient: { useSession: () => ({ ...fake.session, refetch: vi.fn() }) },
}));
vi.mock("./pages/auth/Auth", () => ({
  AuthPage: ({ mode }: { mode: string }) => <div>Auth {mode}</div>,
}));
vi.mock("./lib/calls/call-session", () => ({ syncCallIdentity: () => {} }));
vi.mock("./lib/preferences/remote-images-preference", () => ({
  remoteImagesPreference: { use: () => false },
}));
vi.mock("./lib/platform/performance", () => ({ markOnce: () => {}, markAfterPaint: () => {} }));
vi.mock("./lib/query/rpc", () => ({
  selectedSpaceId: () => null,
  rpc: {
    analytics: { screen: async () => ({ ok: true }) },
    consultant: { status: fake.consultantStatus },
    organizations: { list: async () => ({ organizations: [], activeOrganizationId: null }) },
  },
}));
vi.mock("./components/billing/SubscriptionGate", () => ({
  SubscriptionGate: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./pages/Shell", () => ({ ShellPage: () => <div>Shell</div> }));
vi.mock("./components/call/CallLayout", async () => {
  const { Outlet } = await import("react-router-dom");
  return { CallLayout: () => <Outlet /> };
});
vi.mock("./components/messages/markdown-link-prompt", () => ({
  MarkdownLinkPrompt: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./pages/space/Board", () => ({ BoardPage: () => null }));
vi.mock("./pages/integrations/IntegrationSetup", () => ({ IntegrationSetupPage: () => null }));
vi.mock("./pages/integrations/McpOAuthCallback", () => ({ McpOAuthCallbackPage: () => null }));

import { App } from "./App";
import { queryClient } from "./lib/query/query";

// The consultant gate is real here: it holds the whole app until it knows who signed in.
it("reaches the app after a sign-in on the open sign-in page, without a reload", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  // One render per change of Better Auth's session, as the form's sign-in produces them.
  const render = async (session: SessionState) => {
    fake.session = session;
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={["/sign-in"]}>
            <App />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      await flush();
    });
  };
  try {
    await render({ isPending: false, data: null, error: null });
    expect(container.textContent).toBe("Auth in");
    // The form signed in: the session refetches, then names the user.
    await render({ isPending: true, data: null, error: null });
    await render({ isPending: false, data: { user: { id: "user-1" } }, error: null });
    await act(flush);
    expect(fake.consultantStatus).toHaveBeenCalled();
    // The cache is emptied for the new user before the gate asks, so its answer is not dropped
    // and the page does not stay on «Loading…».
    expect(container.querySelector('[aria-label="Loading…"]')).toBeNull();
    expect(container.textContent).toBe("Shell");
  } finally {
    await act(async () => root.unmount());
    queryClient.clear();
    fake.session = null;
    vi.unstubAllGlobals();
  }
});
