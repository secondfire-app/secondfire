import { ORPCError } from "@orpc/server";
import type { Actor, MemorySheet } from "@rakazo/contracts";
import { memoryFolderColor } from "@rakazo/core";
import { GUEST_ROLE, koalaUseCommonLabel, recordMemoryReceipts } from "@rakazo/db";
import { koalaMemoryFiles } from "../koala-access-memory.js";
import { MemoryFiles } from "../memory-files.js";
import type { RouterContext } from "./context.js";
import { asTenant } from "./context.js";

export function memorySheetsRoutes({ deps, os }: RouterContext) {
  const memory = os.use(async ({ context, next }) => {
    const config = deps.env.memorySheets;
    if (!config) throw new ORPCError("NOT_FOUND", { message: "Memoria non trovata." });
    const actor = context.actor;
    // Agents have no human session. Never authorize from an actor or a space id alone.
    if (!actor || !context.sessionId) throw new ORPCError("UNAUTHORIZED");
    if (actor.spaceId !== config.spaceId) throw new ORPCError("FORBIDDEN");
    return asTenant(actor, async () => {
      const member = await deps.prisma.spaceMember.findUnique({
        where: { spaceId_userId: { spaceId: config.spaceId, userId: actor.userId } },
        select: { role: true, member: { select: { role: true } } },
      });
      if (!member || member.role === GUEST_ROLE || member.member.role === GUEST_ROLE)
        throw new ORPCError("FORBIDDEN");
      const store = koalaMemoryFiles(deps.prisma, actor, new MemoryFiles(config.directory));
      const useOrigin = await koalaUseCommonLabel(deps.prisma, actor);
      return next({ context: { ...context, actor, store, useOrigin } });
    });
  });
  const agents = (actor: Actor) =>
    deps.prisma.bot.findMany({
      where: { spaceId: actor.spaceId },
      select: { name: true, color: true },
      orderBy: { id: "asc" },
    });
  function withAgent<T extends MemorySheet>(
    sheet: T,
    roster: { name: string; color: string }[],
    useOrigin?: MemorySheet["useOrigin"],
  ): T {
    return {
      ...sheet,
      ...(useOrigin ? { useOrigin } : {}),
      color: memoryFolderColor(sheet.folder, roster),
      agentName:
        roster.find((agent) => agent.name.toLowerCase() === sheet.folder.toLowerCase())?.name ??
        sheet.agentName,
    };
  }
  return {
    memorySheets: {
      status: memory.memorySheets.status.handler(() => ({ enabled: true as const })),
      list: memory.memorySheets.list.handler(async ({ context, input }) => {
        const [result, colors] = await Promise.all([
          context.store.list(input.query),
          agents(context.actor),
        ]);
        return {
          ...result,
          sheets: result.sheets.map((sheet) => withAgent(sheet, colors, context.useOrigin)),
        };
      }),
      read: memory.memorySheets.read.handler(async ({ context, input }) =>
        withAgent(
          await context.store.read(input.path),
          await agents(context.actor),
          context.useOrigin,
        ),
      ),
      write: memory.memorySheets.write.handler(async ({ context, input }) => {
        let content = input.content;
        if (input.expectedRevision === null) {
          const person = await deps.prisma.user.findUniqueOrThrow({
            where: { id: context.actor.userId },
            select: { name: true },
          });
          const name = [...person.name]
            .map((character) => (character.charCodeAt(0) < 32 ? " " : character))
            .join("")
            .trim();
          content = `Detto da: ${name}\nQuando: ${new Date().toISOString().slice(0, 10)}\n\n${content}`;
        }
        const sheet = await context.store.write({ ...input, content });
        await recordMemoryReceipts(deps.prisma, context.actor, "write", { document: sheet.path });
        return withAgent(sheet, await agents(context.actor), context.useOrigin);
      }),
    },
  };
}
