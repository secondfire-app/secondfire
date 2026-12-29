import { ClientError } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import type { McpOAuthDefaultClients } from "./oauth/mcp-oauth-default-clients.js";
import { deploymentClient } from "./oauth/mcp-oauth-default-clients.js";
import { McpOAuthRefusedError } from "./oauth/mcp-oauth-errors.js";
import type { OAuthMaterial } from "./oauth/mcp-oauth-material.js";

const gmail = "https://gmailmcp.googleapis.com";

export function isGmail(origin?: string) {
  return origin === gmail || origin === `${gmail}.`;
}

function googleScope(scope: string) {
  if (scope === "email" || scope === "profile")
    return `https://www.googleapis.com/auth/userinfo.${scope}`;
  return scope;
}

type Actor = { prisma: Pick<PrismaClient, "user">; userId: string };

export async function messagesFor(actor?: Actor) {
  const { default: catalog } = await import("@secondfire/i18n/secondfire-catalog", {
    with: { type: "json" },
  });
  const user = await actor?.prisma.user.findUnique({
    where: { id: actor.userId },
    select: { locale: true },
  });
  return user?.locale?.split("-")[0] === "it" ? catalog.it : catalog.en;
}

export function gmailTools(origin: string, scope?: string, actor?: Actor) {
  if (!isGmail(origin) || !scope) return;
  const scopes = new Set(scope.split(/\s+/));
  const has = (permission: string) =>
    scopes.has(`https://www.googleapis.com/auth/gmail.${permission}`);
  const all = has("modify") || scopes.has("https://mail.google.com/");
  const tools = new Set<string>();
  if (all || has("readonly")) {
    tools.add("search_threads");
    tools.add("get_thread");
  }
  if (all || has("compose") || has("drafts.create")) tools.add("create_draft");
  if (all || has("compose") || has("send")) tools.add("send_message");
  return {
    tools,
    refusal: async () =>
      new ClientError("FORBIDDEN", (await messagesFor(actor)).sYdqS5.translation),
  };
}

export function excessGoogleScope(
  material: OAuthMaterial,
  {
    defaultClients,
    mcpEndpoint,
  }: { defaultClients?: McpOAuthDefaultClients; mcpEndpoint?: string | null },
  tokens = material.oauth?.tokens,
) {
  const granted = tokens?.scope;
  if (!granted) return false;
  const configured = (
    material.oauthClient ?? deploymentClient(material, defaultClients ?? {}, mcpEndpoint)
  )?.scope;
  if (!configured) return false;
  const issuer =
    material.oauth?.discoveryState?.authorizationServerUrl ??
    material.oauthClient?.authorization_server;
  if (
    !isGmail(URL.parse(mcpEndpoint ?? "")?.origin) &&
    URL.parse(issuer ?? "")?.origin !== "https://accounts.google.com"
  )
    return false;
  const allowed = new Set(configured.split(/\s+/).map(googleScope));
  allowed.add("offline_access");
  return granted.split(/\s+/).some((scope) => scope && !allowed.has(googleScope(scope)));
}

export class ExcessGoogleScopeError extends McpOAuthRefusedError {
  static async create(actor?: Actor) {
    return new ExcessGoogleScopeError((await messagesFor(actor)).chiR8U.translation);
  }
}
