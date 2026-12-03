import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { requireKoalaCompanyManager } from "@rakazo/db";
import { koalaAccessFacetGuard } from "./koala-access-facets.js";

/** Company management is separate from installation administration and full agent access. */
export const KOALA_COMPANY_MANAGEMENT_RPC = new Set([
  "bots/create",
  "bots/importPreview",
  "bots/importCreate",
  "bots/createFromTemplate",
  "bots/duplicate",
  "bots/update",
  "bots/restoreInstructions",
  "bots/setComputer",
  "bots/archive",
  "bots/restore",
  "bots/remove",
  "bots/claimEmailAddress",
  "bots/rotateWebhookSecret",
  "bots/revealWebhookSecret",
  "mcp/servers/agents",
  "mcp/servers/save",
  "mcp/assignments/approve",
  "mcp/assignments/dismiss",
  "mcp/assignments/replace",
  "skills/start",
  "skills/appendEvent",
  "skills/stop",
  "skills/updateDraft",
  "skills/save",
  "skills/remove",
  "messaging/connections/respond",
  "messaging/connections/revoke",
  "messaging/identities/setBot",
  "messaging/installations/start",
  "messaging/installations/complete",
]);
export async function koalaAccessRpcGuard(
  db: PrismaClient,
  actor: Actor,
  path: readonly string[],
  input?: unknown,
) {
  if (KOALA_COMPANY_MANAGEMENT_RPC.has(path.join("/"))) await requireKoalaCompanyManager(db, actor);
  await koalaAccessFacetGuard(db, actor, path, input);
}
