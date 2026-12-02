import type { SandboxProvider } from "@rakazo/adapter-kit";
import { toComputerRef } from "@rakazo/adapters";
import type { PrismaClient } from "@rakazo/db";
import { koalaComputerForWork, parseComputerMode, runAsTenant } from "@rakazo/db";
import { koalaUseReadFile } from "../../../adapters/src/koala-use-files.js";

/** A trial observes the file where its run wrote it, using that run's audience and normal file policy. */
export async function readEvalRunFile(
  handles: { prisma: PrismaClient; sandbox: SandboxProvider },
  actor: { spaceId: string; userId: string; botId: string },
  runId: string,
  path: string,
) {
  const { spaceId, userId, botId } = actor;
  const scope = { spaceId, userId, botId, runId };
  return runAsTenant({ spaceId, userId }, async () => {
    const run = await handles.prisma.run.findFirstOrThrow({
      where: { id: runId, spaceId, userId, botId },
      select: { bot: { select: { computer: true } } },
    });
    if (!run.bot.computer) throw new Error("The trial run has no computer");
    const disk = await koalaComputerForWork(handles.prisma, scope, run.bot.computer);
    const bytes = await koalaUseReadFile(
      handles.sandbox,
      {
        prisma: handles.prisma,
        botId: actor.botId,
        computerMode: parseComputerMode(disk.scope),
        computer: async () => toComputerRef(disk),
        context: {
          ...scope,
          operationId: runId,
          traceId: runId,
          signal: new AbortController().signal,
        },
      },
      path,
      { maxBytes: 2 * 1024 * 1024 },
    );
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  });
}
