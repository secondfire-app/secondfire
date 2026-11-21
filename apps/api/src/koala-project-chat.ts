import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  addKoalaProjectAgent,
  createKoalaChatsService,
  GUEST_ROLE,
  getKoalaProject,
  KoalaPracticeError,
  moveKoalaChatToProject,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { koalaMemoryFiles } from "./koala-access-memory.js";
import { MemoryFiles } from "./memory-files.js";

/**
 * Koala fork, progetti (21/11/2026): a new chat inside a project, with an agent, a team or more
 * agents, made with the same services as a chat made in the app. The chat keeps its own sharing:
 * it is the person's, inside the project. Its agents and team join the project's people at work.
 */
type Deps = {
  prisma: PrismaClient;
  events: { notify(threadId: string, seq: number): Promise<unknown> };
  env: { memorySheets?: { directory: string; spaceId: string } };
};
const scope = (actor: Actor) => ({ spaceId: actor.spaceId, userId: actor.userId });

export async function createKoalaProjectChat(
  deps: Deps,
  actor: Actor,
  input: { practiceId: string; botIds?: string[]; teamId?: string; clientNonce: string },
): Promise<{ threadId: string; botId: string }> {
  const project = await getKoalaProject(deps.prisma, scope(actor), input.practiceId);
  if (!project.canManage || project.status === "archived")
    throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
  const chats = createKoalaChatsService(deps.prisma);
  const botIds = [...new Set(input.botIds ?? [])];
  let made: { threadId: string; botId: string };
  if (input.teamId) {
    made = await chats.createTeamChat(actor, {
      teamId: input.teamId,
      clientNonce: input.clientNonce,
    });
  } else {
    const [first, ...others] = botIds;
    if (!first) throw new KoalaPracticeError("BAD_REQUEST", "Indica un agente");
    const { threadId } = await chats.create(actor, {
      botId: first,
      clientNonce: input.clientNonce,
    });
    made = { threadId, botId: first };
    for (const botId of others) {
      const added = await chats.addAgent(actor, { threadId, botId });
      if (added.eventSeq !== null)
        await deps.events.notify(threadId, added.eventSeq).catch(() => undefined);
    }
  }
  await moveKoalaChatToProject(deps.prisma, scope(actor), {
    threadId: made.threadId,
    practiceId: project.id,
  });
  const assigned = new Set(project.agents.map((agent) => `${agent.kind}:${agent.id}`));
  const joining = input.teamId
    ? [{ teamId: input.teamId, key: `team:${input.teamId}` }]
    : botIds.map((botId) => ({ botId, key: `agent:${botId}` }));
  for (const { key, ...agent } of joining)
    if (!assigned.has(key))
      await addKoalaProjectAgent(deps.prisma, scope(actor), {
        practiceId: project.id,
        ...agent,
      });
  return made;
}

/** «Sposta in un progetto» from a chat's menu, or out of projects. */
export function moveKoalaProjectChat(
  deps: Pick<Deps, "prisma">,
  actor: Actor,
  input: { threadId: string; practiceId: string | null },
) {
  return moveKoalaChatToProject(deps.prisma, scope(actor), input);
}

/**
 * The project's memory folder on the Memory page: how many sheets and when the last changed.
 * Null counts when this installation keeps no space memory for this space, or for a guest.
 */
export async function koalaProjectMemory(
  deps: Pick<Deps, "prisma" | "env">,
  actor: Actor,
  folder: string,
  sessionId: string | null | undefined,
) {
  const none = { folder, sheets: null, updatedAt: null };
  const config = deps.env.memorySheets;
  if (!config || !sessionId || actor.spaceId !== config.spaceId) return none;
  try {
    const member = await deps.prisma.spaceMember.findUnique({
      where: { spaceId_userId: { spaceId: config.spaceId, userId: actor.userId } },
      select: { role: true, member: { select: { role: true } } },
    });
    if (!member || member.role === GUEST_ROLE || member.member.role === GUEST_ROLE) return none;
    const store = koalaMemoryFiles(deps.prisma, actor, new MemoryFiles(config.directory));
    const prefix = `${folder.toLowerCase()}/`;
    const sheets = (await store.list()).sheets.filter((sheet) =>
      sheet.path.toLowerCase().startsWith(prefix),
    );
    const latest =
      sheets
        .map((sheet) => sheet.updatedAt)
        .sort()
        .at(-1) ?? null;
    return { folder, sheets: sheets.length, updatedAt: latest };
  } catch (error) {
    getLogger().warn("koala.project.memory_unreadable", {
      error: error instanceof Error ? error.message : String(error),
    });
    return none;
  }
}
