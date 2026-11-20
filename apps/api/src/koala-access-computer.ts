import type { Actor } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { requireKoalaBotAccess } from "@rakazo/db";

const controls = new Set([
  "takeover",
  "input",
  "files",
  "readFile",
  "downloadFile",
  "uploadFile",
  "terminalUrl",
  "commands",
  "reset",
  "recover",
  "update",
  "boot",
  "stop",
  "dismissDiskWarning",
  "homeVersions",
  "restoreHomeVersion",
]);

export async function koalaComputerRpcGuard(
  db: PrismaClient,
  actor: Actor,
  operation: string,
  botId: string,
) {
  if (controls.has(operation)) await requireKoalaBotAccess(db, actor, botId, "computer");
  else if (operation === "preview") await requireKoalaBotAccess(db, actor, botId, "activity");
  else if (operation === "screenUrl" || operation === "heartbeat") {
    const access = await requireKoalaBotAccess(db, actor, botId);
    if (!access.boundaries.activity && !access.boundaries.computer)
      throw new ClientError("FORBIDDEN", "Your access does not include this computer");
  }
}

/** A lease acquired before a permission change cannot make a new screen session interactive. */
export async function koalaComputerScreenControl(
  db: PrismaClient,
  actor: Actor,
  botId: string,
  holdsControl: boolean,
) {
  const access = await requireKoalaBotAccess(db, actor, botId);
  if (holdsControl && access.boundaries.computer) return true;
  if (access.boundaries.activity) return false;
  throw new ClientError("FORBIDDEN", "Your access does not include viewing this screen");
}
