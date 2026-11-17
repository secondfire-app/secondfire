import {
  koalaUseBrowserList,
  koalaUseBrowserRead,
  koalaUseBrowserWrite,
  toComputerRef,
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
  return {
    list: (path: string) => koalaUseBrowserList(input, path),
    read: (path: string, maxBytes: number) => koalaUseBrowserRead(input, path, maxBytes),
    write: (path: string, content: Uint8Array) => koalaUseBrowserWrite(input, path, content),
  };
}
