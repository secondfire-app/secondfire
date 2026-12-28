import { getLogger } from "@secondfire/logging";
import { expect, it, vi } from "vitest";
import type { McpConnector } from "./mcp-connector.js";

const gmail = "https://gmailmcp.googleapis.com";
const listing = { result: { resultType: "complete", tools: [{ name: "private_fixture" }] } };
const refusal = (reason: string) => ({
  error: { message: "private_fixture", data: { details: [{ reason }] } },
});

export function refusalCases(
  setup: (
    endpoint: string,
    locale: string,
  ) => {
    connector: McpConnector;
    server: unknown;
    state: {
      sessionNotFound?: number;
      sessionNotFoundResponse?: { status: number; body: string };
      rejectedRequests?: string[];
    };
  },
  context: Parameters<McpConnector["discoverTools"]>[0],
) {
  it.each([
    [gmail, 403, listing, "it-IT", /Google ha rifiutato.*Gmail MCP API.*Gmail API/],
    [gmail, 403, refusal("SERVICE_DISABLED"), "en", /SERVICE_DISABLED.*Gmail MCP API/],
    [gmail, 403, refusal("ACCESS_TOKEN_SCOPE_INSUFFICIENT"), "it", /permessi/],
    ["https://drivemcp.googleapis.com", 403, listing, "en", /Google Drive MCP API/],
    [`${gmail}.example.test`, 403, listing, "en", /^HTTP 403$/],
    [`${gmail}:444`, 403, listing, "it", /^HTTP 403$/],
    [gmail, 500, listing, "en", /^HTTP 500$/],
  ] as const)(
    "keeps rejected lists out of health and discovery for %s %i %j",
    async (origin, status, reply, locale, expected) => {
      const { connector, server, state } = setup(`${origin}/mcp/v1`, locale);
      state.sessionNotFound = 2;
      state.rejectedRequests = [];
      state.sessionNotFoundResponse = {
        status,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...reply }),
      };
      const warn = vi.spyOn(getLogger(), "warn");
      try {
        const probe = await connector.probe(server as never, context);
        const tools = await connector.discoverTools(context);
        expect(probe).toMatchObject({ status: "error", message: expect.stringMatching(expected) });
        expect(tools).toMatchObject([
          { name: "mcp__demo__unavailable", description: expect.stringContaining(probe.message!) },
        ]);
        const tool = tools[0]!;
        const events = [];
        for await (const event of connector.execute(
          { tool: tool.name, route: tool.route, args: {}, executionId: "fixture" },
          context,
        ))
          events.push(event);
        expect(events).toMatchObject([
          { type: "error", message: expect.stringContaining(probe.message!) },
        ]);
        expect(state.rejectedRequests).toEqual(["tools/list", "tools/list"]);
        expect(JSON.stringify(warn.mock.calls)).toContain(`HTTP ${status}`);
        expect(JSON.stringify([probe, tools, warn.mock.calls])).not.toContain("private_fixture");
      } finally {
        warn.mockRestore();
        await connector.close();
      }
    },
  );
}
