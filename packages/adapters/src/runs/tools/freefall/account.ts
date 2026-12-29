import type { ConnectorRoute } from "@secondfire/adapter-kit";
import type { RunContext } from "../../assembly/run-context.js";

export interface Account {
  id: string;
  name: string;
}

const line = (text: string) => text.replace(/\s+/g, " ").trim();
const key = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The account an action uses, by the name its owner knows it by: "none" when the server knows of no
 * account to name, and "hidden" when one is chosen but cannot be told apart from the others.
 */
export function accountOf(
  ctx: Pick<RunContext, "context">,
  route: ConnectorRoute | undefined,
  { action, account }: { action: string; account?: unknown },
): Account | "none" | "hidden" {
  const connections = ctx.context.connectedConnections ?? [];
  const named = (matches: typeof connections) => {
    const [found] = matches;
    if (!found) return "none";
    const name = line(found.displayName);
    const alike = connections.filter(
      (other) =>
        other.connectorId === found.connectorId &&
        other.externalId === found.externalId &&
        line(other.displayName) === name,
    );
    return matches.length === 1 && alike.length === 1 && name ? { id: found.id, name } : "hidden";
  };
  const known = (matches: typeof connections) => {
    const found = named(matches);
    return found === "none" ? "hidden" : found;
  };
  if (route?.connectionId) return known(connections.filter(({ id }) => id === route.connectionId));
  // The label the server gives a connected or installed source, unique among the bot's own.
  if (route?.catalogGroup && account == null)
    return { id: route.resourceId ?? "", name: line(route.catalogGroup) };
  if (route?.connectorId === "mcp") return "hidden";
  // The apps of one session share its tool, and each action's name says which app it uses.
  const app = connections
    .filter(({ connectorId }) => connectorId === (route?.connectorId ?? "composio"))
    .filter(
      ({ externalId }) =>
        externalId === route?.resourceId || key(action).startsWith(key(externalId)),
    )
    .sort((one, other) => other.externalId.length - one.externalId.length);
  const accounts = app.filter(({ externalId }) => externalId === app[0]!.externalId);
  if (account != null) return known(accounts.filter(({ providerRef }) => providerRef === account));
  return named(accounts.filter(({ organizationId }) => !organizationId));
}
