// @vitest-environment jsdom
import { fileURLToPath, URL as NodeURL } from "node:url";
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

const signedIn: SessionState = { isPending: false, data: { user: { id: "user-1" } }, error: null };
const capability = vi.hoisted(() => ({
  enabled: false,
  memoryEnabled: false,
  shellMounts: 0,
  navigate: (_path: string) => {},
  boardLoaded: vi.fn(),
  screen: vi.fn(async () => ({ ok: true })),
  session: null as SessionState | null,
  authMounts: 0,
  syncCallIdentity: vi.fn(),
}));
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));
vi.mock("./lib/bootstrap", () => ({
  getMemorySheetsEnabled: () => capability.memoryEnabled,
  getLabs: () => (capability.enabled ? ["board"] : []),
  subscribeLabs: () => () => {},
}));
vi.mock("./lib/auth/auth", () => ({
  authClient: {
    useSession: () => ({ ...(capability.session ?? signedIn), refetch: vi.fn() }),
  },
}));
vi.mock("./pages/auth/Auth", async () => {
  const { useEffect } = await import("react");
  return {
    AuthPage: ({ mode }: { mode: string }) => {
      useEffect(() => {
        capability.authMounts += 1;
      }, []);
      return <div>Auth {mode}</div>;
    },
  };
});
vi.mock("./lib/calls/call-session", () => ({ syncCallIdentity: capability.syncCallIdentity }));
vi.mock("./lib/preferences/remote-images-preference", () => ({
  remoteImagesPreference: { use: () => false },
}));
vi.mock("./lib/platform/performance", () => ({ markOnce: () => {}, markAfterPaint: () => {} }));
vi.mock("./lib/query/rpc", () => ({
  selectedSpaceId: () => null,
  rpc: {
    analytics: { screen: capability.screen },
    organizations: { list: async () => ({ organizations: [], activeOrganizationId: null }) },
  },
}));
vi.mock("./components/billing/SubscriptionGate", () => ({
  SubscriptionGate: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./pages/Shell", async () => {
  const { useEffect } = await import("react");
  const { useNavigate } = await import("react-router-dom");
  return {
    ShellPage: ({
      memory = false,
      awaySummary = false,
    }: {
      memory?: boolean;
      awaySummary?: boolean;
    }) => {
      capability.navigate = useNavigate();
      useEffect(() => {
        capability.shellMounts++;
      }, []);
      return <div>{memory ? "Memory shell" : awaySummary ? "Away shell" : "Shell"}</div>;
    },
  };
});
vi.mock("./components/call/CallLayout", async () => {
  const { Outlet } = await import("react-router-dom");
  return { CallLayout: () => <Outlet /> };
});
vi.mock("./components/messages/markdown-link-prompt", () => ({
  MarkdownLinkPrompt: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./pages/space/Board", () => {
  capability.boardLoaded();
  return { BoardPage: () => <div>Board page</div> };
});
vi.mock("./pages/integrations/IntegrationSetup", () => ({ IntegrationSetupPage: () => null }));
vi.mock("./pages/integrations/McpOAuthCallback", () => ({ McpOAuthCallbackPage: () => null }));

import { App } from "./App";

it("opens the personal away summary without remounting the chat shell", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  capability.shellMounts = 0;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/app/bot-one"]}>
          <App />
        </MemoryRouter>,
      ),
    );
    await act(async () => capability.navigate("/app/away"));
    expect(container.textContent).toBe("Away shell");
    await act(async () => capability.navigate("/app/g/group-one?m=reply"));
    expect(container.textContent).toBe("Shell");
    expect(capability.shellMounts).toBe(1);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("retains the existing shell guards through one route alias", async () => {
  const { readFileSync } = await import("node:fs");
  const shell = readFileSync(
    fileURLToPath(new NodeURL("./pages/Shell.tsx", import.meta.url)),
    "utf8",
  );
  expect(shell).toContain("memory: memoryRoute");
  // Koala fork, memoria fase 5: the «Approvazioni» page is one more page beside the chat.
  // Bacheca «Novità» e Guida (21/11/2026): two more, through the same alias.
  expect(shell.replace(/\s+/g, " ")).toContain(
    "const memory = memoryRoute || awaySummary || consultantRoute || practicesRoute || collaborationRoute || newsRoute || guideRoute;",
  );
  expect(shell).not.toContain("secondaryPage");
  expect(shell.match(/<Away\.ShellAwaySummary\b/g)).toHaveLength(2);
  expect(shell).not.toContain("useAwaySummary(");
  expect(shell).not.toContain("<AwaySummaryPage");
});

vi.mock("./pages/consultant/ConsultantShell", () => ({
  ConsultantAccountBoundary: ({ children }: { children: import("react").ReactNode }) => children,
}));
