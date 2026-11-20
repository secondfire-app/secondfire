import {
  koalaUseBrowserList,
  koalaUseBrowserRead,
  koalaUseBrowserWrite,
  toComputerRef,
  wakeableComputerRef,
} from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";

import type { Computer } from "@rakazo/db";
import { IsolationError, parseComputerMode } from "@rakazo/db";
import type { RouterDeps } from "./router.js";
import { computerContext } from "./routes/shared.js";

/** Keeps the RPC hooks small and routes live and persisted files through the same reader policy. */
export function koalaUseComputerFiles(
  deps: RouterDeps,
  actor: Actor,
  bot: { id: string; computer: Computer | null },
) {
  const computer = bot.computer;
  if (!computer) throw new IsolationError();
  const input = {
    prisma: deps.prisma,
    sandbox: deps.sandbox,
    home: deps.home,
    botId: bot.id,
    computer: toComputerRef({ ...computer, providerRef: computer.providerRef ?? computer.id }),
    storedComputerId: computer.id,
    homeKey: computer.homeKey,
    computerMode: parseComputerMode(computer.scope),
    running: computer.state === "running" && Boolean(computer.providerRef),
    context: computerContext(actor, bot.id, "files"),
  };
  const liveInput = async () =>
    input.running
      ? { ...input, computer: await wakeableComputerRef(deps.prisma, computer) }
      : input;
  return {
    list: async (path: string) => koalaUseBrowserList(await liveInput(), path),
    read: async (path: string, maxBytes: number) =>
      koalaUseBrowserRead(await liveInput(), path, maxBytes),
    write: async (path: string, content: Uint8Array) =>
      koalaUseBrowserWrite(await liveInput(), path, content),
  };
}
