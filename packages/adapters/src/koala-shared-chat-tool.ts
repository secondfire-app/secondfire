import type { ConnectorTool } from "@rakazo/adapter-kit";
import {
  GROUP_MEMBER_MAX,
  KOALA_SHARED_CHAT_TOOL,
  KoalaSharedChatInputSchema,
} from "@rakazo/contracts";
import type { KoalaAccessScope, PrismaClient } from "@rakazo/db";
import {
  createKoalaChatsService,
  IsolationError,
  KoalaSharedChatRefusedError,
  koalaAccessForBot,
  koalaJohnnyWrote,
  koalaVisibleBots,
  runAsSystem,
} from "@rakazo/db";
import { z } from "zod";
import { koalaCompanyToolRefusal } from "./koala-access-tools.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolHandlers } from "./runs/tools/run-tool-gate.js";
import { refusal } from "./runs/turn/tool-refusal.js";
import { createFleetGroup } from "./tools/fleet-tools.js";

/**
 * Koala fork, chat condivisa (21/11/2026). The owner asked Koala Manager for a chat shared with
 * the whole team; it had no tool for it, created an agent instead and said the team could see it.
 * This tool does what a person does in the app, with that person's permissions:
 * - one agent: a new chat with it, shared at once with the people (koalaChats create + Share);
 * - two or more agents: a group chat (the same as create_group), which every person who can see
 *   all its agents finds in their list.
 * Only the person's own message can ask for it: outside content (an email, a web page, a file, a
 * tool result) makes it ask the person every time (run-tool-gate.ts), and a turn that a routine,
 * a chat app or Johnny started is refused here.
 */
export const koalaSharedChatDefinition: ConnectorTool = {
  name: KOALA_SHARED_CHAT_TOOL,
  description:
    "Create a chat shared with people of this space, as a person does in the app with a new chat and Share. people: exact names, or everyone: true. agents: exact names (default: only you), or all_agents: true; two or more make a group chat. Only people and agents the person can already invite. Say who sees it as the result says.",
  inputSchema: z.toJSONSchema(KoalaSharedChatInputSchema, { io: "input" }),
};

const NOT_PERSON =
  "Solo la persona della chat, con un suo messaggio, può chiedere una chat condivisa. Dille che cosa serve e chiedile di chiederlo lei.";

/** Before any approval: only a turn the person started with their own message may share. */
export async function koalaSharedChatRefusal(ctx: RunContext, name: string) {
  if (name !== KOALA_SHARED_CHAT_TOOL) return null;
  if (
    !ctx.source.ownerStartedRun ||
    ctx.run.trigger === "routine" ||
    ctx.run.trigger === "messaging"
  )
    return refusal("koala_shared_chat_not_person", NOT_PERSON);
  const sourceMessageId = ctx.run.sourceMessageId;
  if (sourceMessageId && (await koalaJohnnyWrote(ctx.deps.prisma, sourceMessageId)))
    return refusal("koala_shared_chat_not_person", NOT_PERSON);
  return null;
}

type Person = { id: string; name: string; internal: boolean };
type Agent = { id: string; name: string };

const same = (a: string, b: string) =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** Exact names (any case), or ids; every one must match exactly one row. */
function pick<T extends { id: string; name: string }>(
  rows: readonly T[],
  wanted: readonly string[],
  what: "person" | "agent",
): T[] | { error: string } {
  const found: T[] = [];
  for (const value of wanted) {
    const byId = rows.find((row) => row.id === value);
    const byName = rows.filter((row) => same(row.name, value));
    if (!byId && byName.length > 1)
      return {
        error:
          what === "person"
            ? `Più persone si chiamano «${value}»: chiedi alla persona quale.`
            : `Più agenti si chiamano «${value}»: usa list_fleet e passa l'id.`,
      };
    const row = byId ?? byName[0];
    if (!row)
      return {
        error:
          what === "person"
            ? `Nello spazio non c'è nessuna persona «${value}» che tu possa invitare. Dillo alla persona e chiedi come procedere.`
            : `Nello spazio non c'è nessun agente «${value}» che la persona possa usare. Usa list_fleet per i nomi.`,
      };
    if (!found.some((other) => other.id === row.id)) found.push(row);
  }
  return found;
}

async function spacePeople(prisma: PrismaClient, spaceId: string): Promise<Person[]> {
  return runAsSystem(
    "Koala shared chat: the people of the turn's space",
    () =>
      prisma.$queryRaw<Person[]>`
      SELECT m."userId" AS id,u.name,koala_levels_internal_member(m."spaceId",m."userId") AS internal FROM space_members m JOIN "user" u ON u.id=m."userId"
      WHERE m."spaceId"=${spaceId} ORDER BY lower(u.name),u.id`,
  );
}

/** The space's active agents the person can see, in the list's order. */
async function personAgents(prisma: PrismaClient, scope: KoalaAccessScope): Promise<Agent[]> {
  const bots = await runAsSystem("Koala shared chat: the agents of the turn's space", () =>
    prisma.bot.findMany({
      where: { spaceId: scope.spaceId, archivedAt: null },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      select: { id: true, name: true },
    }),
  );
  return runAsSystem("Koala shared chat: the agents the turn's person can see", () =>
    koalaVisibleBots(prisma, scope, bots),
  );
}

const listText = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names.at(-1)}` : (names[0] ?? "");

function seenBy(people: readonly Person[], requester: string) {
  const others = people.filter((person) => person.id !== requester).map((person) => person.name);
  return others.length ? `La vedono anche ${listText(others)}.` : "Per ora la vedi solo tu.";
}

async function shareOneAgent(
  ctx: RunContext,
  scope: KoalaAccessScope,
  input: { title: string; agent: Agent; people: Person[] | "everyone" },
  everyone: Person[],
  effectKey: string,
) {
  try {
    const created = await createKoalaChatsService(ctx.deps.prisma).createShared(scope, {
      botId: input.agent.id,
      clientNonce: `koala-shared-chat:${effectKey}`,
      title: input.title,
      people: input.people === "everyone" ? "everyone" : input.people.map((person) => person.id),
    });
    const people = everyone.filter(
      (person) => person.id === scope.userId || created.userIds.includes(person.id),
    );
    return {
      created: "chat",
      threadId: created.threadId,
      title: input.title,
      agents: [input.agent.name],
      people: people.map((person) => person.name),
      say: `Ho creato la chat condivisa «${input.title}» con ${input.agent.name}. ${seenBy(people, scope.userId)}`,
    };
  } catch (error) {
    if (error instanceof KoalaSharedChatRefusedError) {
      const names = error.userIds.map(
        (id) => everyone.find((person) => person.id === id)?.name ?? id,
      );
      return {
        error: `Non ho creato la chat: ${listText(names)} non può usare ${input.agent.name}, quindi non posso invitarl${names.length > 1 ? "i" : "o"}. Dillo alla persona e chiedi come procedere.`,
      };
    }
    if (error instanceof IsolationError)
      return { error: `Non ho creato la chat: la persona non può usare ${input.agent.name}.` };
    throw error;
  }
}

async function shareGroup(
  ctx: RunContext,
  scope: KoalaAccessScope,
  input: { title: string; agents: Agent[]; people: Person[] | "everyone" },
  everyone: Person[],
) {
  const { prisma } = ctx.deps;
  const company = await koalaCompanyToolRefusal(prisma, scope, "create_group");
  if (company)
    return {
      error:
        "Non ho creato la chat: una chat con più agenti è un gruppo, e i gruppi li creano solo il titolare e gli amministratori. Dillo alla persona e chiedi come procedere.",
    };
  const live = await prisma.bot.findUnique({
    where: { id: ctx.bot.id },
    select: { fleetManagement: true },
  });
  if (!live?.fleetManagement)
    return {
      error:
        "Non ho creato la chat: per questo agente la gestione degli agenti e dei gruppi è spenta. Dillo alla persona e chiedi come procedere.",
    };
  // Among people who can see all agents, guests also need a named invitation.
  const named = input.people === "everyone" ? [] : input.people.map((person) => person.id);
  const sees = (person: Person) =>
    runAsSystem("Koala shared chat: who would see the group", async () => {
      for (const agent of input.agents) {
        const access = await koalaAccessForBot(prisma, { ...scope, userId: person.id }, agent.id);
        if (access.level === "hidden") return false;
      }
      return true;
    });
  const viewers: Person[] = [];
  for (const person of everyone)
    if ((person.internal || named.includes(person.id)) && (await sees(person)))
      viewers.push(person);
  if (input.people !== "everyone") {
    const refused = input.people.filter((person) => !viewers.some((row) => row.id === person.id));
    if (refused.length)
      return {
        error: `Non ho creato la chat: ${listText(refused.map((person) => person.name))} non può vedere tutti questi agenti, quindi non vedrebbe il gruppo. Dillo alla persona e chiedi come procedere.`,
      };
  }
  const group = await createFleetGroup(
    ctx.deps,
    ctx.fleetRun,
    {
      name: input.title,
      botIds: input.agents.map((agent) => agent.id),
    },
    named,
  );
  if ("error" in group) return { error: `Non ho creato la chat: ${group.error}` };
  const invited = input.people === "everyone" ? viewers : input.people;
  // As a Share does for its new readers: the chat comes up unread in their list.
  for (const person of invited.filter((row) => row.id !== scope.userId))
    await runAsSystem(
      "Koala shared chat: the invited person's unread group chat",
      () =>
        prisma.$executeRaw`INSERT INTO thread_reads ("threadId","spaceId","userId",unread,"lastReadSeq")
        VALUES (${group.threadId},${scope.spaceId},${person.id},true,-1)
        ON CONFLICT("threadId","userId") DO UPDATE SET unread=true`,
    );
  return {
    created: "group",
    groupId: group.groupId,
    threadId: group.threadId,
    title: group.name,
    agents: group.members.map((member) => member.name),
    people: viewers.map((person) => person.name),
    say: `Ho creato la chat di gruppo «${group.name}» con ${listText(group.members.map((member) => member.name))}. ${seenBy(viewers, scope.userId)}`,
  };
}

export const koalaSharedChatTools: ToolHandlers = {
  async [KOALA_SHARED_CHAT_TOOL](ctx, call) {
    const refused = await koalaSharedChatRefusal(ctx, KOALA_SHARED_CHAT_TOOL);
    if (refused) return call.finish({ error: NOT_PERSON });
    const parsed = KoalaSharedChatInputSchema.safeParse(call.args);
    if (!parsed.success)
      return call.finish({
        error: `${parsed.error.issues[0]?.message ?? "Invalid input"}. title is required (at most 80 characters).`,
      });
    const input = parsed.data;
    const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
    const { prisma } = ctx.deps;
    const everyone = await spacePeople(prisma, scope.spaceId);
    const agentsSeen = await personAgents(prisma, scope);
    const agents = input.all_agents
      ? agentsSeen
      : input.agents?.length
        ? pick(agentsSeen, input.agents, "agent")
        : agentsSeen.filter((agent) => agent.id === ctx.bot.id);
    if ("error" in agents) return call.finish(agents);
    if (!agents.length)
      return call.finish({
        error: "Non ho creato la chat: la persona non può usare questo agente.",
      });
    if (agents.length > GROUP_MEMBER_MAX)
      return call.finish({
        error: `Lo spazio ha ${agents.length} agenti e una chat di gruppo ne tiene al massimo ${GROUP_MEMBER_MAX}: chiedi alla persona quali mettere.`,
      });
    // The person asking is in the chat anyway; naming them too is not an error.
    const named = input.everyone
      ? ("everyone" as const)
      : pick(everyone, input.people ?? [], "person");
    if (named !== "everyone" && "error" in named) return call.finish(named);
    const people =
      named === "everyone" ? named : named.filter((person) => person.id !== scope.userId);
    const request = { title: input.title, people };
    const [agent] = agents;
    return call.finish(
      agents.length === 1 && agent
        ? await shareOneAgent(ctx, scope, { ...request, agent }, everyone, call.effectKey)
        : await shareGroup(ctx, scope, { ...request, agents }, everyone),
    );
  },
};
