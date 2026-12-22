import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, it, vi } from "vitest";
import { McpSession } from "./mcp-transport.js";
import type { OAuthMaterial } from "./oauth/mcp-oauth-material.js";
import { summarize } from "./oauth/mcp-oauth-material.js";
import { requestRefresh, StoredMcpOAuthProvider } from "./oauth/mcp-oauth-provider.js";

const endpoint = "https://gmailmcp.googleapis.com/mcp";
const read = "https://www.googleapis.com/auth/gmail.readonly";
const compose = "https://www.googleapis.com/auth/gmail.compose";
const tokens = { access_token: "fixture", token_type: "Bearer", scope: `${read} ${compose}` };

function client(scope?: string, url = endpoint) {
  const material: OAuthMaterial = { oauthClient: { client_id: "fixture", scope } };
  const persist = vi.fn(async () => undefined);
  const provider = new StoredMcpOAuthProvider("fixture", material, persist, {
    redirectUri: "https://app.example.test/callback",
    mcpEndpoint: url,
    onAuthorization: () => {},
  });
  return { material, provider, persist };
}

describe("configured OAuth scope", () => {
  it.each([
    [401, 'Bearer scope="read write"'],
    [401, "Bearer"],
    [403, 'Bearer error="insufficient_scope", scope="read write"'],
  ] as const)("limits %i %s through the SDK", async (status, challenge) => {
    const url = new URL("https://mcp.example.test/mcp");
    const { provider } = client("read", url.href);
    const issuer = "https://auth.example.test";
    const transport = new StreamableHTTPClientTransport(url, {
      authProvider: provider,
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (request.method === "POST")
          return new Response(null, { status, headers: { "WWW-Authenticate": challenge } });
        if (request.url.includes("oauth-protected-resource"))
          return Response.json({
            resource: url.href,
            authorization_servers: [issuer],
            scopes_supported: ["read", "write"],
          });
        return Response.json({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          response_types_supported: ["code"],
          code_challenge_methods_supported: ["S256"],
          scopes_supported: ["read", "offline_access"],
        });
      },
    });
    await transport.start();
    try {
      await expect(
        transport.send({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
      ).rejects.toThrow();
      expect(provider.authorizationUrl?.searchParams.getAll("scope")).toEqual([
        "read offline_access",
      ]);
    } finally {
      await transport.close();
    }
  });

  it.each(["email", "profile"])(
    "accepts either Google spelling of %s without allowing other grants",
    async (short) => {
      const full = `https://www.googleapis.com/auth/userinfo.${short}`;
      const url = "https://calendar.example.test/mcp";
      for (const [scope, granted] of [
        [short, full],
        [full, short],
      ] as const) {
        const { provider, material } = client(scope, url);
        material.oauth = {
          discoveryState: { authorizationServerUrl: "https://accounts.google.com" },
        };
        await provider.saveTokens({ ...tokens, scope: granted });
        expect(summarize(material, {}, url).status).toBe("connected");
        await expect(
          provider.saveTokens({ ...tokens, scope: `${granted} ${read}` }),
        ).rejects.toThrow(/permissions/);
        expect((await provider.tokens())?.scope).toBe(granted);
      }
    },
  );

  it("rejects broader Gmail grants before writing", async () => {
    const { provider, persist, material } = client(read);
    await expect(provider.saveTokens(tokens)).rejects.toThrow(/permissions/);
    expect(persist).not.toHaveBeenCalled();
    expect(material.oauth?.tokens).toBeUndefined();
  });

  it("refuses broader permissions during a locked refresh with a default client", async () => {
    const issuer = "https://auth.example.test";
    const material: OAuthMaterial = {
      oauth: { discoveryState: { authorizationServerUrl: issuer } },
    };
    await expect(
      requestRefresh(
        material,
        "fixture",
        async (_input, init) =>
          init?.method === "POST"
            ? Response.json(tokens)
            : Response.json({
                issuer,
                authorization_endpoint: `${issuer}/authorize`,
                token_endpoint: `${issuer}/token`,
                response_types_supported: ["code"],
              }),
        false,
        {
          [`${issuer}/`]: {
            client_id: "fixture",
            scope: read,
            servers: [new URL(endpoint).origin],
          },
        },
        endpoint,
        true,
      ),
    ).rejects.toThrow(/permissions/);
  });

  it("withholds an existing broad grant without deleting it", async () => {
    const { provider, material } = client(read);
    material.oauth = { tokens };
    expect(summarize(material, {}, endpoint).status).toBe("reconnect");
    expect(await provider.tokens()).toBeUndefined();
    const runtime = new StoredMcpOAuthProvider("fixture", material, async () => undefined, {
      mcpEndpoint: endpoint,
    });
    await expect(runtime.tokens()).rejects.toMatchObject({ code: "MCP_REAUTHORIZATION_REQUIRED" });
    expect(material.oauth.tokens).toEqual(tokens);
  });
});

it("limits only configured Gmail sessions, including direct calls", async () => {
  for (const [url, scope, allowed] of [
    [endpoint, read, ["search_threads", "get_thread"]],
    ["https://gmailmcp.googleapis.com./mcp", read, ["search_threads", "get_thread"]],
    [endpoint, compose, ["create_draft", "send_message"]],
    [
      endpoint,
      `${read} ${compose}`,
      ["search_threads", "get_thread", "create_draft", "send_message"],
    ],
    [endpoint, undefined, undefined],
    ["https://gmailmcp.googleapis.com.example.test/mcp", read, undefined],
  ] as const) {
    const { provider } = client(scope, url);
    const session = new McpSession();
    const names = [
      "search_threads",
      "get_thread",
      "create_draft",
      "send_message",
      "reply",
      "update_draft",
    ];
    vi.spyOn(session.client, "connect").mockResolvedValue();
    vi.spyOn(session.client, "listTools").mockResolvedValue({
      tools: names.map((name) => ({ name, inputSchema: { type: "object" as const } })),
    });
    const call = vi.spyOn(session.client, "callTool").mockResolvedValue({ content: [] });
    await session.connectRemote({
      url,
      authProvider: provider,
      transport: "sse",
      allowLegacySse: true,
    });
    try {
      expect((await session.listTools()).tools.map((t) => t.name)).toEqual(allowed ?? names);
      if (allowed) {
        await expect(session.callTool("reply")).rejects.toThrow();
        expect(call).not.toHaveBeenCalled();
      } else {
        await provider.saveTokens(tokens);
        expect(await provider.tokens()).toEqual(tokens);
        await session.callTool("reply");
        expect(call).toHaveBeenCalledOnce();
      }
    } finally {
      await session.close();
    }
  }
});
