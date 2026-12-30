import { createHash } from "node:crypto";
import type { AdapterContext } from "@secondfire/adapter-kit";
import { stableJsonValue } from "@secondfire/core/node/approval-effect-key";

/** The account of one connection, or nothing when its row keeps only the app's name. */
export function connectedAccount(app: string, providerRef: string | undefined): string | undefined {
  const ref = providerRef?.trim();
  return ref && ref.toLowerCase() !== app.toLowerCase() ? ref : undefined;
}

/** A server and its settings: a new sign-in or address gives it a new revision. */
export const mcpAccount = (id: string, revision: unknown) => `${id}@${String(revision)}`;

interface Install {
  id: string;
  source: string;
  config: unknown;
  secretId: string | null;
}

/** An installed source has no revision, so its address, settings and saved key stand for one. */
export function installAccount(install: Install): string {
  const { id, source, config, secretId } = install;
  const settings = stableJsonValue([source, config ?? null, secretId]);
  return mcpAccount(id, createHash("sha256").update(settings).digest("hex"));
}

/**
 * The way to an installed source for a call that has to be confirmed. An MCP server confirms it
 * once its session is open. The other sources have nothing left to prepare, so they do it here.
 */
export async function confirmedRemote<Remote extends object>(
  install: Install & { kind: string },
  { confirmCall }: AdapterContext,
  remote: Remote,
) {
  const authorizeTool = async () => confirmCall?.(installAccount(install));
  if (install.kind === "mcp") return { ...remote, authorizeTool };
  await authorizeTool();
  return remote;
}
