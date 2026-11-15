import { createHash } from "node:crypto";
import type {
  AdapterContext,
  ConnectorCall,
  ConnectorEvent,
  ConnectorProvider,
  ConnectorTool,
} from "@rakazo/adapter-kit";
import type { McpServer, McpServerHealth } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { availableInSpace } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { redactConnectorPayload, sanitizeConnectorError } from "./connector-safety.js";
import { DEFAULT_MCP_DISCOVERY_TIMEOUT_MS } from "./mcp-connector.js";
import { McpSession } from "./mcp-transport.js";
import type { RemoteTransportDependencies } from "./remote-mcp.js";
import { mcpToolFields } from "./remote-mcp.js";
import type { SpaceMemoryConfig } from "./space-memory-config.js";
import { normalizeMemoryEndpoint } from "./space-memory-config.js";

const CONNECTOR_ID = "koala_space_memory";
const RESOURCE_ID = "koala-space-memory";
// Longer than the transport's maximum total tool-call timeout.
const IDLE_MS = 20 * 60_000;
const RETRY_MS = 30_000;
const UNAVAILABLE = "La memoria dello spazio non è disponibile. Riprova più tardi.";
type SessionEntry = {
  session: McpSession;
  ready: Promise<void>;
  runId?: string;
  timer?: ReturnType<typeof setTimeout>;
  tools: Set<string>;
};

/** Installation memory joins the ordinary connector registry, so the run's approval gate still owns every call. */
export class SpaceMemoryConnector implements ConnectorProvider {
  private readonly sessions = new Map<string, SessionEntry>();
  private readonly revision: string;
  private readonly createdAt = new Date().toISOString();
  private observed: McpServerHealth = {
    status: "unknown",
    message: null,
    toolCount: null,
    checkedAt: null,
  };
  private retryAt = 0;
  private probing?: Promise<McpServerHealth>;
  constructor(
    private readonly config: SpaceMemoryConfig,
    private readonly prisma: PrismaClient,
    private readonly options: {
      network?: RemoteTransportDependencies;
      discoveryTimeoutMs?: number;
    } = {},
  ) {
    // Bind one-time approvals to this exact installation configuration without exposing its URL.
    this.revision = createHash("sha256").update(JSON.stringify(config)).digest("hex");
  }

  describe() {
    return {
      id: CONNECTOR_ID,
      contractVersion: "1",
      adapterVersion: "1",
      capabilities: { discover: true, oauth: false, secretsBrokered: false },
    };
  }

  private async eligible(context: AdapterContext): Promise<boolean> {
    if (context.spaceId !== this.config.spaceId || !context.botId) return false;
    const personal = await this.prisma.mcpServer.findMany({
      where: { ...availableInSpace(context), enabled: true },
      select: { slug: true, endpoint: true },
    });
    return !personal.some((server) => {
      if (server.slug === this.config.slug) return true;
      if (!server.endpoint) return false;
      try {
        return normalizeMemoryEndpoint(server.endpoint) === this.config.url;
      } catch {
        return false;
      }
    });
  }

  private async session(context: AdapterContext): Promise<SessionEntry> {
    const key = JSON.stringify([
      context.spaceId,
      context.userId,
      context.runId ?? context.operationId,
    ]);
    let entry = this.sessions.get(key);
    if (!entry) {
      const session = new McpSession();
      const ready = session
        .connectRemote({
          url: this.config.url,
          transport: "streamable-http",
          // This session can address only the configured URL. Personal providers retain their policy.
          urlPolicy: { allowPrivateEndpoint: true, allowedUrls: [this.config.url] },
          network: this.options.network,
          signal: context.signal,
        })
        .then(() => undefined);
      entry = { session, ready, runId: context.runId, tools: new Set() };
      this.sessions.set(key, entry);
    }
    clearTimeout(entry.timer);
    const current = entry;
    entry.timer = setTimeout(() => {
      void this.drop(key, current);
    }, IDLE_MS);
    entry.timer.unref();
    try {
      await entry.ready;
      return entry;
    } catch (error) {
      await this.drop(key, entry);
      throw error;
    }
  }

  private async drop(key: string, entry: SessionEntry): Promise<void> {
    if (this.sessions.get(key) === entry) this.sessions.delete(key);
    clearTimeout(entry.timer);
    await entry.session.close().catch(() => undefined);
  }

  private failure(error: unknown): void {
    getLogger().warn("space memory MCP unavailable", {
      spaceId: this.config.spaceId,
      reason: sanitizeConnectorError(error, [this.config.url]),
    });
    this.observed = {
      status: "error",
      message: null,
      toolCount: null,
      checkedAt: new Date().toISOString(),
    };
    this.retryAt = Date.now() + RETRY_MS;
  }

  private async list(context: AdapterContext): Promise<ConnectorTool[]> {
    if (Date.now() < this.retryAt) return [];
    const budget = this.options.discoveryTimeoutMs ?? DEFAULT_MCP_DISCOVERY_TIMEOUT_MS;
    const signal =
      budget > 0 ? AbortSignal.any([context.signal, AbortSignal.timeout(budget)]) : context.signal;
    try {
      const entry = await this.session({ ...context, signal });
      const { tools } = await entry.session.listTools({ signal });
      entry.tools = new Set(tools.map((tool) => tool.name));
      this.observed = {
        status: "ok",
        message: null,
        toolCount: tools.length,
        checkedAt: new Date().toISOString(),
      };
      this.retryAt = 0;
      return tools.map((tool) => ({
        name: `mcp__${this.config.slug}__${tool.name}`,
        description: String(
          redactConnectorPayload(tool.description ?? tool.name, [this.config.url]),
        ),
        ...mcpToolFields(tool),
        route: {
          connectorId: CONNECTOR_ID,
          resourceId: RESOURCE_ID,
          resourceRevision: this.revision,
          toolName: tool.name,
          catalogGroup: this.config.slug,
        },
      }));
    } catch (error) {
      if (!context.signal.aborted) this.failure(error);
      const key = JSON.stringify([
        context.spaceId,
        context.userId,
        context.runId ?? context.operationId,
      ]);
      const entry = this.sessions.get(key);
      if (entry) await this.drop(key, entry);
      return [];
    }
  }

  async discoverTools(context: AdapterContext): Promise<ConnectorTool[]> {
    return (await this.eligible(context)) ? this.list(context) : [];
  }

  async resolveCall(
    call: ConnectorCall,
    context: AdapterContext,
  ): Promise<{ call: ConnectorCall; tool: ConnectorTool } | undefined> {
    if (
      call.route?.connectorId !== CONNECTOR_ID &&
      !call.tool.startsWith(`mcp__${this.config.slug}__`)
    )
      return undefined;
    const tool = (await this.discoverTools(context)).find(
      (tool) =>
        tool.name === call.tool ||
        (call.route?.connectorId === CONNECTOR_ID && tool.route?.toolName === call.route.toolName),
    );
    return tool ? { tool, call: { ...call, tool: tool.name, route: tool.route } } : undefined;
  }

  async *execute(call: ConnectorCall, context: AdapterContext): AsyncIterable<ConnectorEvent> {
    const route = call.route;
    if (
      route?.connectorId !== CONNECTOR_ID ||
      route.resourceId !== RESOURCE_ID ||
      route.resourceRevision !== this.revision ||
      !(await this.eligible(context))
    ) {
      yield {
        type: "error",
        message: "Memoria dello spazio non disponibile per questa esecuzione.",
      };
      return;
    }
    let used: SessionEntry | undefined;
    try {
      const entry = await this.session(context);
      used = entry;
      if (!entry.tools.has(route.toolName)) {
        yield { type: "error", message: "Strumento della memoria non disponibile." };
        return;
      }
      const result = await entry.session.callTool(route.toolName, call.args, {
        signal: context.signal,
      });
      yield { type: "result", data: redactConnectorPayload(result, [this.config.url]) };
    } catch (error) {
      if (!context.signal.aborted) {
        this.failure(error);
        if (used) {
          const key = JSON.stringify([
            context.spaceId,
            context.userId,
            context.runId ?? context.operationId,
          ]);
          await this.drop(key, used);
        }
      }
      yield { type: "error", message: UNAVAILABLE };
    }
  }

  /** Read-only settings probe; never discloses the endpoint or the remote error. */
  async health(spaceId: string): Promise<McpServerHealth | undefined> {
    if (spaceId !== this.config.spaceId) return undefined;
    if (this.observed.checkedAt && Date.now() - Date.parse(this.observed.checkedAt) < RETRY_MS)
      return this.observed;
    this.probing ??= (async () => {
      const operationId = "space-memory-health";
      await this.list({
        operationId,
        traceId: operationId,
        spaceId,
        userId: "installation",
        signal: new AbortController().signal,
      });
      const key = JSON.stringify([spaceId, "installation", operationId]);
      const entry = this.sessions.get(key);
      if (entry) await this.drop(key, entry);
      return this.observed;
    })().finally(() => {
      this.probing = undefined;
    });
    return this.probing;
  }

  async server(spaceId: string): Promise<McpServer | undefined> {
    const health = await this.health(spaceId);
    if (!health) return undefined;
    return {
      id: RESOURCE_ID,
      spaceId,
      managedBy: "installation",
      name: "Memoria dello spazio",
      slug: this.config.slug,
      description: "",
      transport: "streamable_http",
      endpoint: null,
      command: null,
      hasArgs: false,
      envKeys: [],
      fileKeys: [],
      headerKeys: [],
      hasSecret: false,
      oauthStatus: "none",
      oauthClientId: null,
      health,
      enabled: true,
      verbatimResults: false,
      revision: 1,
      allBots: true,
      createdAt: this.createdAt,
      updatedAt: health.checkedAt ?? this.createdAt,
    };
  }

  endRun(runId: string): void {
    for (const [key, entry] of this.sessions) if (entry.runId === runId) void this.drop(key, entry);
  }
  async close(): Promise<void> {
    await Promise.all([...this.sessions].map(([key, entry]) => this.drop(key, entry)));
  }
}
