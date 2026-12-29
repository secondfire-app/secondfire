import type { Actor, HomeSources } from "@secondfire/contracts";
import { mcpPresetForEndpoint } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { loadUsableBotMcpServers } from "@secondfire/db";
import type { McpOAuthBroker } from "../mcp/oauth/mcp-oauth.js";
import { connectedContextFor } from "./connection-context.js";
import type { ConnectorRegistry } from "./connector-registry.js";

/** Product catalog identifiers only. A personal label or server slug is never a capability. */
function firstJobSource(id: string | undefined): keyof HomeSources | undefined {
  switch (id?.toLowerCase().replace(/[-_ ]/g, "")) {
    case "gmail":
    case "googlemail":
    case "outlook":
    case "microsoftoutlook":
      return "mail";
    case "googlecalendar":
    case "outlookcalendar":
    case "microsoftcalendar":
      return "calendar";
    case "quickbooks":
    case "xero":
    case "paypal":
    case "stripe":
      return "invoices";
  }
}

/** Use the same Space policy and bot assignments as a run without contacting any provider. */
export async function firstJobSources(
  prisma: PrismaClient,
  actor: Actor,
  botId: string,
  connectors: Pick<ConnectorRegistry, "managed">,
  mcpOAuth: Pick<McpOAuthBroker, "summaryFor">,
) {
  const sources: HomeSources = { mail: false, calendar: false, invoices: false };
  const [apps, servers] = await Promise.all([
    connectedContextFor(prisma, actor),
    loadUsableBotMcpServers(prisma, { ...actor, botId }),
  ]);
  for (const app of apps.connectedConnections ?? []) {
    const kind = firstJobSource(app.externalId);
    if (kind && connectors.managed(app.connectorId)) sources[kind] = true;
  }
  const limited = new Set(
    servers.assigned.filter((row) => !row.allowAllTools).map((row) => row.serverId),
  );
  for (const server of servers.servers) {
    // A restricted tool list can allow sending without allowing any reads.
    if (limited.has(server.id) || server.organizationTools || server.healthStatus === "error")
      continue;
    const kind = firstJobSource(mcpPresetForEndpoint(server.endpoint)?.id);
    if (!kind || sources[kind]) continue;
    const grant = await mcpOAuth.summaryFor(server, actor);
    if (grant.status === "connected" || (server.healthStatus === "ok" && grant.hasBearerToken))
      sources[kind] = true;
  }
  return sources;
}
