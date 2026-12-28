import type { AdapterContext, MemoryStore } from "@secondfire/adapter-kit";
import { RoutingMemoryStore } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { assertCanChangeBot, canViewBot, IsolationError } from "@secondfire/db";

type NoteAccess = Pick<PrismaClient, "bot" | "spaceMember"> &
  Partial<Pick<PrismaClient, "botMember">>;

type OrganizationNoteRow = {
  scope: "user" | "bot" | "member";
  botId: string | null;
};

export async function listOrganizationNotes(
  memory: MemoryStore,
  input: { scope?: "user" | "bot" | "member"; botId?: string },
  context: AdapterContext,
  prisma: NoteAccess,
) {
  if (!(memory instanceof RoutingMemoryStore)) return undefined;
  const store = await memory.arkbrain(context);
  const rows = await store?.list(input, context);
  if (!rows) return rows;
  const visible = [];
  for (const row of rows) {
    if (
      !row.botId ||
      (await canViewBot(prisma, { spaceId: context.spaceId, userId: context.userId }, row.botId))
    ) {
      visible.push(row);
    }
  }
  return visible;
}

async function assertVisibleOrganizationNote(
  prisma: NoteAccess,
  actor: Pick<Actor, "spaceId" | "userId">,
  note: OrganizationNoteRow,
) {
  if (!note.botId) return;
  if (note.scope === "bot") {
    const bot = await prisma.bot.findFirst({
      where: { id: note.botId, spaceId: actor.spaceId },
      select: { id: true, userId: true, conversationMode: true, access: true, spaceRole: true },
    });
    if (!bot) throw new IsolationError();
    await assertCanChangeBot(prisma, actor, bot);
    return;
  }
  if (!(await canViewBot(prisma, actor, note.botId))) throw new IsolationError();
}

export async function organizationNote(
  memory: MemoryStore,
  actor: Actor,
  id: string,
  context: AdapterContext,
  prisma: NoteAccess,
) {
  if (!(memory instanceof RoutingMemoryStore)) return;
  const store = await memory.arkbrain(actor, true);
  if (!store) return;
  const rows = await store.list({}, context);
  const shared = rows.find((row) => row.id === id);
  const note = shared ?? (await store.findPrivateNote(id, context));
  if (!note) throw new IsolationError();
  await assertVisibleOrganizationNote(prisma, actor, note);
  return note;
}

export async function usesOrganizationNotes(memory: MemoryStore, actor: Actor) {
  return memory instanceof RoutingMemoryStore && Boolean(await memory.arkbrain(actor));
}
