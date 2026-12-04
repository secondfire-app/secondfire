// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { McpServersOverlay } from "./integrations/McpServersOverlay";

const api = vi.hoisted(() => ({
  mcp: { servers: { list: vi.fn() }, assignments: { all: async () => [] } },
  bots: { list: async () => [] },
  me: async () => ({}),
  organizations: { list: async () => ({ organizations: [], activeOrganizationId: null }) },
}));
vi.mock("../lib/query/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));
vi.mock("../components/integrations/space-availability", () => ({
  useOwnSpaces: () => [],
  reachesOtherSpaces: () => false,
}));
vi.mock("../lib/integrations/mcp-connect", () => ({
  MCP_OAUTH_CHANNEL: "memory-test",
  mcpOAuthRedirectUri: () => "",
  connectMcpOauth: vi.fn(),
}));
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  Plural: ({ value, one, other }: { value: number; one: string; other: string }) =>
    (value === 1 ? one : other).replace("#", String(value)),
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) =>
      parts.reduce((result, part, i) => result + (i ? String(values[i - 1]) : "") + part, ""),
  }),
}));
vi.mock("@rakazo/ui-web", async () => {
  const { createElement } = await import("react");
  const container = ({ children }: { children: ReactNode }) => createElement("div", null, children);
  return {
    ...Object.fromEntries(
      ["Dialog", "DialogClose", "DialogContent", "DialogHeader", "DialogTitle"].map((name) => [
        name,
        container,
      ]),
    ),
    Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) =>
      createElement("button", { onClick }, children),
  };
});
it.each([undefined, "koala-space-memory"])(
  "renders the managed row without editable controls, even for an edit deep link (%s)",
  async (editServerId) => {
    api.mcp.servers.list.mockResolvedValue([
      {
        id: "koala-space-memory",
        managedBy: "installation",
        name: "memoria-koala",
        health: { status: "ok", toolCount: 2, message: null, checkedAt: null },
      },
    ]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(
          <QueryClientProvider client={client}>
            <McpServersOverlay
              editServerId={editServerId}
              stdioEnabled={false}
              onClose={() => {}}
            />
          </QueryClientProvider>,
        ),
      );
      await vi.waitFor(() =>
        expect(host.querySelector('[data-testid="space-memory-server"]')?.textContent).toContain(
          "2 tools",
        ),
      );
      const row = host.querySelector('[data-testid="space-memory-server"]')!;
      expect(row.textContent).toContain("Space memory");
      expect(row.querySelector("button,input,a")).toBeNull();
      expect(host.querySelector("#mcp-name")).toBeNull();
    } finally {
      await act(async () => root.unmount());
      host.remove();
      client.clear();
    }
  },
);
