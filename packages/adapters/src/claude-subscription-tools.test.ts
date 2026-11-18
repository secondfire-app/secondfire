import { UNAVAILABLE_SUBSCRIPTION_MESSAGE } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { applyCredential } from "./integrations/connector-http.js";
import { prepareGraphqlInstall } from "./integrations/graphql-connectors.js";
import { prepareApiInstall, verifyMcpInstall } from "./integrations/installed-connectors.js";
import { McpConnector } from "./mcp/mcp-connector.js";
import { assertMcpMaterialCarriesNoSubscriptionToken } from "./mcp/mcp-oauth.js";
import { secureFetch } from "./mcp/mcp-transport.js";
import { createSafeRemoteFetch } from "./mcp/remote-mcp.js";

const token = "sk-ant-oat-invented-test-only";
const fixed = new Error(UNAVAILABLE_SUBSCRIPTION_MESSAGE);
const publicResolver = async () => [{ address: "203.0.113.10", family: 4 as const }];
const spy = () => vi.fn<typeof globalThis.fetch>(async () => Response.json({}));

async function refused(run: () => Promise<unknown>) {
  const error = await run().then(
    () => undefined,
    (caught: unknown) => caught as Error,
  );
  expect(error).toEqual(fixed);
  expect(String(error?.message)).not.toContain(token);
}

describe("Claude subscription tokens never reach a tool source", () => {
  it.each([
    ["credential", { auth: { type: "bearer" } }, token],
    ["header", { auth: { type: "none" }, headers: { "x-trace": token } }, undefined],
  ])(
    "an API tool source sends nothing with a token in its %s",
    async (_label, config, credential) => {
      const fetch = spy();
      await refused(() =>
        prepareApiInstall({
          source: "https://api.example.test/openapi.json",
          config,
          credential,
          remote: { fetch, resolveHostname: publicResolver },
        }),
      );
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["credential", { auth: { type: "bearer" } }, token],
    ["header", { auth: { type: "none" }, headers: { "x-trace": token } }, undefined],
  ])(
    "a GraphQL tool source sends nothing with a token in its %s",
    async (_label, config, credential) => {
      const fetch = spy();
      await refused(() =>
        prepareGraphqlInstall({
          source: "https://api.example.test/graphql",
          config,
          credential,
          remote: { fetch, resolveHostname: publicResolver },
        }),
      );
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("an installed MCP source sends nothing with a token as its credential", async () => {
    const fetch = spy();
    await refused(() =>
      verifyMcpInstall({
        source: "https://mcp.example.test/mcp",
        config: { auth: { type: "bearer" } },
        credential: token,
        remote: { fetch, resolveHostname: publicResolver },
      }),
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("applyCredential refuses a token in the credential or a header", () => {
    const url = new URL("https://api.example.test/");
    expect(() => applyCredential(url, {}, { type: "query", name: "key" }, token)).toThrow(fixed);
    expect(() => applyCredential(url, { "x-trace": token }, { type: "none" })).toThrow(fixed);
    expect(url.search).toBe("");
  });

  it.each([
    ["a header", "https://api.example.test/", { headers: { "x-api-key": token } }],
    ["a Headers object", "https://api.example.test/", { headers: new Headers({ a: token }) }],
    ["the URL", `https://api.example.test/?key=${token}`, undefined],
  ])("the shared remote fetch refuses a token in %s", async (_label, url, init) => {
    const fetch = spy();
    const safe = createSafeRemoteFetch(fetch, publicResolver);
    await refused(() => safe(url, init));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("the MCP transport refuses a token in a configured header before any request", () => {
    const fetch = spy();
    expect(() =>
      secureFetch(
        new URL("https://mcp.example.test/mcp"),
        {},
        { headers: { Authorization: `Bearer ${token}` } },
        { fetch, resolveHostname: publicResolver },
      ),
    ).toThrow(fixed);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["secret", { secret: token }],
    ["header", { headers: { "x-api-key": token } }],
    ["env value", { env: { API_KEY: token } }],
    ["launch argument", { args: ["--token", token] }],
    ["OAuth client secret", { oauthClient: { client_id: "c", client_secret: token } }],
  ])("custom MCP material with a token in its %s is refused", (_label, material) => {
    expect(() => assertMcpMaterialCarriesNoSubscriptionToken(material as never)).toThrow(fixed);
  });

  it.each([
    ["secret", { secret: token }],
    ["header", { headers: { "x-api-key": token } }],
  ])("a custom MCP server with a token in its %s is never contacted", async (_label, material) => {
    const fetch = spy();
    const server = {
      id: "server-1",
      slug: "demo",
      transport: "streamable_http",
      endpoint: "https://mcp.example.test/mcp",
      secretId: "secret-1",
      args: [],
      revision: 1,
    };
    const assignment = {
      botId: "bot-1",
      serverId: "server-1",
      spaceId: "w1",
      userId: "u1",
      allowAllTools: true,
      allowedTools: [],
      server,
    };
    const prisma = {
      mcpServer: { findMany: async () => [], findFirst: async () => null },
      botMcpServer: {
        findMany: vi.fn(async () => [assignment]),
        findFirst: vi.fn(async () => assignment),
      },
      mcpServerHealth: { upsert: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn() },
      secret: { findFirst: vi.fn(async () => ({ id: "secret-1", ciphertext: "c" })) },
    };
    const secrets = { load: vi.fn(async () => JSON.stringify(material)) };
    const connector = new McpConnector(prisma as never, secrets as never, {
      network: { fetch, resolveHostname: publicResolver },
    });
    const context = {
      operationId: "test",
      traceId: "test",
      spaceId: "w1",
      userId: "u1",
      botId: "bot-1",
      signal: new AbortController().signal,
    };
    const tools = await connector.discoverTools(context as never);
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.stringify(tools)).not.toContain(token);
  });
});
