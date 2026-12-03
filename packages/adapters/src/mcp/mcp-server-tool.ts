import type { McpTransport } from "@rakazo/contracts";
import { McpRemoteEndpointSchema, McpTransportSchema } from "@rakazo/contracts";
import { ClientError, deriveMcpSlug } from "@rakazo/core";
import { availableInSpace, proposeKoalaInstallation } from "@rakazo/db";
import { toStringRecord } from "../memory/memory-provider-factory.js";
import type { ExecutorDeps } from "../runs/executor/executor-deps.js";
import { removeMcpServerInTransaction } from "./mcp-server-removal.js";
import { assertNoMcpEndpointCredential } from "./remote-mcp.js";

export { deriveMcpSlug } from "@rakazo/core";

const MAX_HEADERS = 32;

export type ParsedMcpServerArgs = {
  slug: string;
  name: string;
  description: string;
  transport: Exclude<McpTransport, "stdio">;
  endpoint: string;
  headers: Record<string, string>;
  secret?: string;
  assignToSelf: boolean;
};

/** Returns undefined for anything that would fail server-side validation,
 * so the model gets a single actionable error instead of a partial create. */
export function parseMcpServerToolArgs(
  args: Record<string, unknown>,
): ParsedMcpServerArgs | undefined {
  const name = typeof args.name === "string" ? args.name.trim().slice(0, 120) : "";
  if (!name) return undefined;
  const parsedTransport = McpTransportSchema.safeParse(args.transport);
  if (!parsedTransport.success || parsedTransport.data === "stdio") return undefined;
  const transport = parsedTransport.data;

  const endpoint = typeof args.endpoint === "string" ? args.endpoint.trim() : "";
  if (!McpRemoteEndpointSchema.safeParse(endpoint).success) return undefined;

  const headers = toStringRecord(args.headers);
  if (Object.keys(headers).length > MAX_HEADERS) return undefined;

  return {
    slug: deriveMcpSlug(name),
    name,
    description: typeof args.description === "string" ? args.description.slice(0, 2000) : "",
    transport,
    endpoint,
    headers,
    secret:
      typeof args.secret === "string" && args.secret ? args.secret.slice(0, 16384) : undefined,
    assignToSelf: args.assign_to_self !== false,
  };
}

/** Serialized credential blob for the encrypted secret store; null when the
 * server has no static credential material. */
export function buildMcpCredentialBlob(parsed: {
  secret?: string;
  /** Stdio launch arguments, which may carry tokens. */
  args?: string[];
  env?: Record<string, string>;
  files?: Record<string, string>;
  headers?: Record<string, string>;
  oauthClient?: {
    clientId: string;
    clientSecret?: string;
    scope?: string;
    authorizationServer?: string;
    authorizationParams?: string;
  } | null;
}): string | null {
  const env = parsed.env ?? {};
  const headers = parsed.headers ?? {};
  const files = parsed.files ?? {};
  const args = parsed.args ?? [];
  const client = parsed.oauthClient;
  if (
    !parsed.secret &&
    args.length === 0 &&
    !client &&
    Object.keys(env).length === 0 &&
    Object.keys(headers).length === 0 &&
    Object.keys(files).length === 0
  ) {
    return null;
  }
  return JSON.stringify({
    secret: parsed.secret,
    env,
    headers,
    ...(Object.keys(files).length > 0 ? { files } : {}),
    ...(args.length > 0 ? { args } : {}),
    ...(client
      ? {
          oauthClient: {
            client_id: client.clientId,
            ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
            ...(client.scope ? { scope: client.scope } : {}),
            ...(client.authorizationParams
              ? { authorization_params: client.authorizationParams }
              : {}),
            ...(client.authorizationServer
              ? { authorization_server: new URL(client.authorizationServer).href }
              : {}),
          },
        }
      : {}),
  });
}

/** Heuristic for whether the approval card should lead with OAuth: remote
 * servers without a static credential usually need browser authorization. */
export function needsOAuthProbe(parsed: {
  transport: string;
  secret?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
}): boolean {
  if (parsed.transport === "stdio") return false;
  const env = parsed.env ?? {};
  const headers = parsed.headers ?? {};
  return !parsed.secret && Object.keys(env).length === 0 && Object.keys(headers).length === 0;
}

/** Legacy tool name for a remote MCP installation proposal. */
export async function addMcpServerFromTool(
  deps: Pick<ExecutorDeps, "prisma">,
  run: { id: string; spaceId: string; userId: string; botId: string },
  args: Record<string, unknown>,
) {
  if (args.transport === "stdio") {
    return {
      error: "Bots can't add local (stdio) MCP servers. Ask an admin to add it in Settings.",
    };
  }
  const parsed = parseMcpServerToolArgs(args);
  if (!parsed) {
    return {
      error:
        "Invalid MCP server details. Required: name, transport (streamable_http|sse), and an endpoint URL.",
    };
  }
  try {
    assertNoMcpEndpointCredential(parsed.endpoint);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid MCP endpoint" };
  }
  if (parsed.secret || Object.keys(parsed.headers).length > 0) {
    return { error: "Invia l’indirizzo senza credenziali. Le aggiunge l’amministratore." };
  }
  try {
    const { id } = await proposeKoalaInstallation(
      deps.prisma,
      { spaceId: run.spaceId, userId: run.userId, botId: run.botId, runId: run.id },
      { kind: "mcp", source: parsed.endpoint, name: parsed.name },
    );
    return { ok: true, proposed: true, id };
  } catch (error) {
    if (error instanceof ClientError) return { error: error.message };
    throw error;
  }
}

/** remove_mcp_server: removes one of the run owner's remote servers available in the run's space. */
export async function removeMcpServerFromTool(
  deps: Pick<ExecutorDeps, "prisma" | "events">,
  run: { spaceId: string; userId: string },
  args: Record<string, unknown>,
) {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  if (!name) return { error: "Give the name of the MCP server to remove." };
  const servers = await deps.prisma.mcpServer.findMany({
    where: availableInSpace(run),
    select: { id: true, name: true, slug: true, transport: true, secretId: true },
  });
  const named = servers.filter((server) => server.name.toLowerCase() === name.toLowerCase());
  const slug = deriveMcpSlug(name);
  const matches = named.length > 0 ? named : servers.filter((server) => server.slug === slug);
  const remote = servers.filter((server) => server.transport !== "stdio");
  if (matches.length === 0) {
    return {
      error: `No MCP server named "${name}". Remote servers here: ${
        remote.map((server) => server.name).join(", ") || "none"
      }.`,
    };
  }
  if (matches.length > 1) {
    return {
      error: `More than one MCP server matches "${name}"; ask the user to remove it in Settings.`,
    };
  }
  const [server] = matches as [(typeof matches)[number]];
  if (server.transport === "stdio") {
    return { error: "Local (stdio) MCP servers are removed in Settings." };
  }
  const seqs = await deps.prisma.$transaction((tx) =>
    removeMcpServerInTransaction(tx, run, server),
  );
  for (const event of seqs) {
    await deps.events.notify(event.threadId, event.seq);
  }
  return { ok: true, removed: server.name };
}
