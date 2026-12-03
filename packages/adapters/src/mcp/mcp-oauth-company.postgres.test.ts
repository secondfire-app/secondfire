import { runAsSystem, runAsTenant, withKoalaAccessSubject } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { withSecretPersistence } from "../secrets/secret-persistence.js";
import { EncryptedSecretStore } from "../secrets/secrets.js";
import { McpOAuthBroker } from "./mcp-oauth.js";

const endpoint = "https://mcp.postiz.com/mcp-oauth-dynamic";
const issuer = "https://issuer.example.test";
const redirectUri = "https://app.example.test/mcp/oauth/callback";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Organization MCP OAuth on PostgreSQL", () => {
  let fx: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const secrets = new EncryptedSecretStore("invented-mcp-test-encryption-key");
  const person = (key: string) => ({ spaceId: fx.id("space"), userId: fx.id(key) });

  beforeAll(async () => {
    fx = await createKoalaUseFixture();
    await fx.owner.query('UPDATE spaces SET "isDefault"=true WHERE id=$1', [fx.id("space")]);
  }, 120_000);
  afterAll(async () => {
    await secrets.close();
    await fx?.cleanup();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("connects as a Postiz delegate and refreshes as a granted non-admin agent", async () => {
    const serverId = fx.id("postiz");
    const manager = person("T");
    const delegate = person("M");
    const member = person("N");
    await runAsSystem("seed the configured company OAuth client", async () => {
      const stored = await secrets.put(JSON.stringify({ oauthClient: { client_id: "invented" } }), {
        ...manager,
        botId: "test",
        operationId: "seed",
        traceId: "seed",
        signal: new AbortController().signal,
      });
      await fx.db.secret.create({
        data: {
          id: stored.id,
          organizationId: manager.spaceId,
          kind: "mcp",
          ciphertext: stored.ciphertext,
        },
      });
      await fx.db.mcpServer.create({
        data: {
          id: serverId,
          organizationId: manager.spaceId,
          slug: "postiz",
          name: "Postiz test",
          endpoint,
          transport: "streamable_http",
          secretId: stored.id,
        },
      });
    });
    await fx.owner.query(
      'INSERT INTO koala_postiz_profiles ("serverId","organizationId","externalWorkspaceId","externalProfileId") VALUES ($1,$2,$3,$4)',
      [serverId, manager.spaceId, "workspace-test", "profile-test"],
    );
    const grant = (key: string) =>
      fx.owner.query(
        `INSERT INTO koala_operational_delegations
        (id,"organizationId","userId",action,"serverId","grantedBy")
        VALUES ($1,$2,$3,'postiz_connect',$4,$5)`,
        [fx.id(key), manager.spaceId, delegate.userId, serverId, manager.userId],
      );
    const revoke = (key: string) =>
      fx.owner.query(
        'UPDATE koala_operational_delegations SET "revokedAt"=now(),"revokedBy"=$1 WHERE id=$2',
        [manager.userId, fx.id(key)],
      );
    await fx.owner.query(
      `INSERT INTO koala_level_resources ("spaceId",kind,resource) VALUES ($1,'tool',$2)`,
      [manager.spaceId, serverId],
    );
    const allow = (recipient: "person" | "agent", who: string) =>
      fx.owner.query(
        `INSERT INTO koala_level_grants ("spaceId",kind,resource,recipient,who)
        VALUES ($1,'tool',$2,$3,$4)`,
        [manager.spaceId, serverId, recipient, who],
      );
    await grant("revoked-delegation");
    const flow = { serverId, ...delegate, redirectUri };
    const exchanges: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        if (input.endsWith("/me")) return Response.json({ organization: { id: "workspace-test" } });
        if (input.endsWith("/integrations")) return Response.json([{ id: "profile-test" }]);
        throw new Error("Unexpected Postiz account request");
      }),
    );
    const network = {
      resolveHostname: async () => [{ address: "203.0.113.10", family: 4 }],
      fetch: vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (url.pathname === "/mcp-oauth-dynamic") return new Response(null, { status: 401 });
        if (url.pathname.startsWith("/.well-known/oauth-protected-resource"))
          return Response.json({ resource: endpoint, authorization_servers: [issuer] });
        if (url.pathname === "/.well-known/oauth-authorization-server")
          return Response.json({
            issuer,
            authorization_endpoint: `${issuer}/authorize`,
            token_endpoint: `${issuer}/token`,
            response_types_supported: ["code"],
            code_challenge_methods_supported: ["S256"],
          });
        if (url.pathname === "/token") {
          const type = new URLSearchParams(await request.text()).get("grant_type")!;
          exchanges.push(type);
          return Response.json({
            access_token: type === "refresh_token" ? "rotated" : "issued",
            refresh_token: type === "refresh_token" ? "new-refresh" : "first-refresh",
            token_type: "Bearer",
            expires_in: 3600,
          });
        }
        throw new Error(`Unexpected OAuth request ${url.pathname}`);
      }),
    };
    const prisma = withSecretPersistence(fx.db, secrets);
    const broker = new McpOAuthBroker(prisma, secrets, network);
    const begin = async () => {
      const started = await runAsTenant(delegate, () => broker.begin(flow));
      if (started.status !== "authorization_required") throw new Error("Expected an OAuth session");
      return {
        ...delegate,
        sessionId: started.sessionId,
        state: started.sessionId,
        code: "invented",
      };
    };
    const readPointer = async () =>
      (
        await fx.owner.query<{ secretId: string }>(
          'SELECT "secretId" FROM mcp_servers WHERE id=$1',
          [serverId],
        )
      ).rows[0]?.secretId;
    const beforeBegin = await readPointer();
    const revokedSession = await begin();
    expect(beforeBegin).toBeTruthy();
    expect(await readPointer()).not.toBe(beforeBegin);
    // Keep the delegate's read access so the callback must check the delegation itself.
    await allow("person", delegate.userId);
    await revoke("revoked-delegation");
    await expect(runAsTenant(delegate, () => broker.complete(revokedSession))).rejects.toThrow(
      "delega",
    );
    await expect(runAsTenant(delegate, () => broker.begin(flow))).rejects.toThrow("delega");
    expect(exchanges).toEqual([]);

    await grant("active-delegation");
    const session = await begin();
    // Complete from storage, as a second API process would.
    const callback = new McpOAuthBroker(prisma, secrets, network);
    const revision = await runAsTenant(
      delegate,
      async () => (await fx.db.mcpServer.findUniqueOrThrow({ where: { id: serverId } })).revision,
    );
    await expect(runAsTenant(delegate, () => callback.complete(session))).resolves.toMatchObject({
      serverId,
      revision: revision + 1,
    });
    expect(exchanges).toEqual(["authorization_code"]);
    const realNow = Date.now;
    let elapsed = 2 * 3600 * 1000;
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + elapsed);
    await revoke("active-delegation");

    const scope = { ...member, botId: fx.id("bot") };
    await allow("person", member.userId);
    await allow("agent", scope.botId);
    const asAgent = <T>(work: () => Promise<T>) =>
      runAsTenant({ ...member, workPractices: [] }, () => withKoalaAccessSubject(scope, work));
    const provider = await asAgent(async () => {
      const [access] = await fx.db.$queryRaw<{ person: boolean }[]>`
          SELECT koala_approval_person(${scope.spaceId}) AS person`;
      expect(access?.person).toBe(false);
      const server = await fx.db.mcpServer.findUniqueOrThrow({ where: { id: serverId } });
      const provider = await broker.providerFor(server, scope);
      if (!provider) throw new Error("Expected an OAuth provider for the granted agent");
      await expect(provider.tokens()).resolves.toMatchObject({ access_token: "rotated" });
      const fresh = await fx.db.mcpServer.findUniqueOrThrow({ where: { id: serverId } });
      expect(fresh.secretId).not.toBe(server.secretId);
      expect(
        (await fx.owner.query("SELECT id FROM secrets WHERE id=$1", [server.secretId])).rowCount,
      ).toBe(0);
      return provider;
    });
    await fx.owner.query(
      `DELETE FROM koala_level_grants WHERE "spaceId"=$1 AND kind='tool' AND resource=$2
        AND recipient='agent' AND who=$3`,
      [manager.spaceId, serverId, scope.botId],
    );
    elapsed += 2 * 3600 * 1000;
    await expect(asAgent(() => provider.tokens())).resolves.toBeUndefined();
    expect(exchanges).toEqual(["authorization_code", "refresh_token"]);
  }, 30_000);
});
