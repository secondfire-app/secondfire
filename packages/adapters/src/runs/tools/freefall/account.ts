import type { ConnectorRoute } from "@secondfire/adapter-kit";
import {
  connectedAccount,
  installAccount,
  mcpAccount,
} from "../../../integrations/secondfire-connected-source.js";
import type { RunContext } from "../../assembly/run-context.js";

/** An account by the name its owner knows and by the reference the connector will use. */
export interface Account {
  name?: string;
  ref?: string;
}

const line = (text: string) => text.replace(/\s+/g, " ").trim();
const key = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The apps of a Composio session share a tool that carries no connector of its own. */
export const connectorOf = (route: ConnectorRoute | undefined) => route?.connectorId ?? "composio";

/** A connected server or an installed source, whose settings decide where the call goes. */
async function sourceRef(ctx: Pick<RunContext, "deps">, route: ConnectorRoute) {
  const { connectorId, resourceId = "", resourceRevision } = route;
  if (connectorId !== "installed") return mcpAccount(resourceId, resourceRevision);
  const install = await ctx.deps.prisma.capabilityInstall.findUnique({
    where: { id: resourceId },
    select: { id: true, source: true, config: true, secretId: true },
  });
  return install ? installAccount(install) : undefined;
}

/**
 * The account an action uses: empty when the server knows of none, and "hidden" when one is chosen
 * but cannot be told apart from the others or pinned to one reference.
 */
export async function accountOf(
  ctx: Pick<RunContext, "context" | "deps">,
  route: ConnectorRoute | undefined,
  { action, account, gateway }: { action: string; account?: unknown; gateway?: boolean },
): Promise<Account | "hidden"> {
  const connections = ctx.context.connectedConnections ?? [];
  const known = (matches: typeof connections): Account | "hidden" => {
    const [found] = matches;
    if (!found || matches.length > 1) return "hidden";
    const name = line(found.displayName);
    const alike = connections.filter(
      (other) =>
        other.connectorId === found.connectorId &&
        other.externalId === found.externalId &&
        line(other.displayName) === name,
    );
    const ref = connectedAccount(found.externalId, found.providerRef);
    return alike.length === 1 && name && ref ? { name, ref } : "hidden";
  };
  if (route?.connectionId) return known(connections.filter(({ id }) => id === route.connectionId));
  // The label the server gives a connected or installed source, unique among the bot's own. A
  // gateway's card already starts with it.
  if (route && (route.catalogGroup || gateway) && account == null) {
    const ref = await sourceRef(ctx, route);
    const name = gateway ? undefined : line(route.catalogGroup!);
    return ref ? { name, ref } : "hidden";
  }
  if (route?.connectorId === "mcp") return "hidden";
  // The apps of one session share its tool, and each action's name says which app it uses.
  const app = connections
    .filter(({ connectorId }) => connectorId === connectorOf(route))
    .filter(
      ({ externalId }) =>
        externalId === route?.resourceId || key(action).startsWith(key(externalId)),
    )
    .sort((one, other) => other.externalId.length - one.externalId.length);
  const accounts = app.filter(({ externalId }) => externalId === app[0]!.externalId);
  if (account != null) return known(accounts.filter(({ providerRef }) => providerRef === account));
  const personal = accounts.filter(({ organizationId }) => !organizationId);
  return personal.length ? known(personal) : {};
}
