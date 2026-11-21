import type { ConnectorTool } from "@rakazo/adapter-kit";
import {
  KOALA_PROJECT_CREATE_TOOL,
  KOALA_PROJECT_MOVE_CHAT_TOOL,
  KOALA_PROJECT_UPDATE_TOOL,
  KoalaProjectCreateInputSchema,
  KoalaProjectMoveChatInputSchema,
  KoalaProjectUpdateInputSchema,
} from "@rakazo/contracts";
import type { KoalaProject, PrismaClient } from "@rakazo/db";
import {
  addKoalaPracticePerson,
  addKoalaProjectAgent,
  createKoalaAgentTeamsService,
  createKoalaPractice,
  getKoalaProject,
  KoalaPracticeError,
  koalaAsPerson,
  koalaJohnnyWrote,
  koalaPracticeCandidates,
  koalaText,
  koalaVisibleBots,
  listKoalaProjects,
  moveKoalaChatToProject,
  removeKoalaPracticePerson,
  removeKoalaProjectAgent,
  runAsSystem,
  updateKoalaProject,
} from "@rakazo/db";
import { z } from "zod";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolHandlers } from "./runs/tools/run-tool-gate.js";
import { refusal } from "./runs/turn/tool-refusal.js";

/**
 * Koala fork, progetti (21/11/2026), approved by the owner: an agent creates a project, changes
 * its stage, due date or people, or moves its chat into one, only on the person's explicit
 * request and with that person's permissions (the projects' barrier checks them, as in the app).
 * Outside content asks every time (run-tool-gate.ts).
 */
export const koalaProjectDefinitions: ConnectorTool[] = [
  {
    name: KOALA_PROJECT_CREATE_TOOL,
    description:
      "Create a project: the work place of one goal, like «Sito web», with its chats, files and memory folder. Only when the person asks. stage: todo, in_progress or done; due_date: YYYY-MM-DD; client, people, agents, teams: exact names.",
    inputSchema: z.toJSONSchema(KoalaProjectCreateInputSchema, { io: "input" }),
  },
  {
    name: KOALA_PROJECT_UPDATE_TOOL,
    description:
      "Change a project: its name, stage (todo, in_progress, done), due date (YYYY-MM-DD, empty to clear), people, agents or teams. Only when the person asks. project: its exact name.",
    inputSchema: z.toJSONSchema(KoalaProjectUpdateInputSchema, { io: "input" }),
  },
  {
    name: KOALA_PROJECT_MOVE_CHAT_TOOL,
    description:
      "Move this chat into a project (project: its exact name), or out of projects (out_of_projects: true). Only when the person asks.",
    inputSchema: z.toJSONSchema(KoalaProjectMoveChatInputSchema, { io: "input" }),
  },
];

const NAMES = new Set<string>([
  KOALA_PROJECT_CREATE_TOOL,
  KOALA_PROJECT_UPDATE_TOOL,
  KOALA_PROJECT_MOVE_CHAT_TOOL,
]);
const NOT_PERSON =
  "Solo la persona, con un suo messaggio, può chiedere di creare o cambiare un progetto. Dille che cosa serve e chiedile di chiederlo lei.";
const STAGE_WORDS = { todo: "da fare", in_progress: "in corso", done: "fatto" } as const;

/** Before any approval: only a turn the person started with their own message. */
export async function koalaProjectRefusal(ctx: RunContext, name: string) {
  if (!NAMES.has(name)) return null;
  if (
    !ctx.source.ownerStartedRun ||
    ctx.run.trigger === "routine" ||
    ctx.run.trigger === "messaging"
  )
    return refusal("koala_project_not_person", NOT_PERSON);
  const sourceMessageId = ctx.run.sourceMessageId;
  if (sourceMessageId && (await koalaJohnnyWrote(ctx.deps.prisma, sourceMessageId)))
    return refusal("koala_project_not_person", NOT_PERSON);
  return null;
}

const same = (a: string, b: string) =>
  a.replace(/\s+/g, " ").trim().toLocaleLowerCase() ===
  b.replace(/\s+/g, " ").trim().toLocaleLowerCase();
type Found = { ids: string[] } | { error: string };

function pick<T extends { id: string; name: string }>(
  rows: T[],
  values: readonly string[],
  what: string,
): Found {
  const ids: string[] = [];
  for (const value of values) {
    const matches = rows.filter((row) => row.id === value || same(row.name, value));
    if (matches.length !== 1 || !matches[0])
      return {
        error:
          matches.length > 1
            ? `Più ${what} si chiamano «${value}»: chiedi alla persona quale.`
            : `Non trovo ${what} «${value}» che la persona possa scegliere.`,
      };
    ids.push(matches[0].id);
  }
  return { ids };
}

async function agentIds(ctx: RunContext, values: readonly string[]) {
  if (!values.length) return { ids: [] };
  const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
  const bots = await runAsSystem("Koala projects: the agents the turn's person can use", async () =>
    koalaVisibleBots(
      ctx.deps.prisma,
      scope,
      await ctx.deps.prisma.bot.findMany({
        where: { spaceId: scope.spaceId, archivedAt: null },
        select: { id: true, name: true },
      }),
    ),
  );
  return pick(bots, values, "agenti");
}

async function teamIds(ctx: RunContext, values: readonly string[]) {
  if (!values.length) return { ids: [] };
  const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
  const { teams } = await createKoalaAgentTeamsService(ctx.deps.prisma).list(scope);
  return pick(teams, values, "team");
}

async function clientId(prisma: PrismaClient, spaceId: string, name: string) {
  // Clients the person sees (the barrier decides); a new one when none has this name.
  const rows = await prisma.$queryRaw<Array<{ id: string; name: string }>>`
    SELECT id, name FROM koala_clients WHERE "spaceId" = ${spaceId} AND "archivedAt" IS NULL`;
  for (const row of rows)
    if (
      same(await koalaText(prisma, "koala_clients", row.id, spaceId).open("name", row.name), name)
    )
      return row.id;
  return null;
}

async function people(
  prisma: PrismaClient,
  scope: { spaceId: string; userId: string },
  project: KoalaProject,
  add: readonly string[],
  remove: readonly string[],
) {
  if (add.length) {
    const candidates = (await koalaPracticeCandidates(prisma, scope, project.id)).map((row) => ({
      ...row,
      id: row.userId,
    }));
    const found = pick(candidates, add, "persone");
    if ("error" in found) return found;
    for (const userId of found.ids) {
      const person = candidates.find((row) => row.id === userId);
      if (person)
        await addKoalaPracticePerson(prisma, scope, {
          practiceId: project.id,
          userId,
          role: person.role,
        });
    }
  }
  if (remove.length) {
    const found = pick(
      project.members.map((member) => ({ ...member, id: member.userId })),
      remove,
      "persone nel progetto",
    );
    if ("error" in found) return found;
    for (const userId of found.ids)
      await removeKoalaPracticePerson(prisma, scope, { practiceId: project.id, userId });
  }
  return null;
}

function explain(error: unknown) {
  if (error instanceof KoalaPracticeError)
    return {
      error: `Non ho fatto la modifica al progetto: ${error.message}. Dillo alla persona e chiedi come procedere.`,
    };
  throw error;
}

function describe(project: KoalaProject) {
  return [
    `«${project.title}»`,
    `stato ${STAGE_WORDS[project.stage]}`,
    project.dueDate ? `scadenza ${project.dueDate}` : "senza scadenza",
    project.clientName ? `cliente ${project.clientName}` : undefined,
    `persone: ${project.members.map((member) => member.name).join(", ") || "nessuna"}`,
    project.agents.length
      ? `agenti e team: ${project.agents.map((agent) => agent.name).join(", ")}`
      : undefined,
  ]
    .filter(Boolean)
    .join(", ");
}

async function findProject(ctx: RunContext, name: string) {
  const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
  const projects = await listKoalaProjects(ctx.deps.prisma, scope);
  const matches = projects.filter((project) => project.id === name || same(project.title, name));
  if (matches.length !== 1 || !matches[0])
    return {
      error:
        matches.length > 1
          ? `Più progetti si chiamano «${name}»: chiedi alla persona quale.`
          : `Nessun progetto «${name}» che la persona veda.`,
    };
  return { project: matches[0] };
}

async function assign(
  ctx: RunContext,
  practiceId: string,
  change: {
    addAgents: string[];
    removeAgents: string[];
    addTeams: string[];
    removeTeams: string[];
  },
) {
  const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
  for (const botId of change.addAgents)
    await addKoalaProjectAgent(ctx.deps.prisma, scope, { practiceId, botId });
  for (const teamId of change.addTeams)
    await addKoalaProjectAgent(ctx.deps.prisma, scope, { practiceId, teamId });
  for (const botId of change.removeAgents)
    await removeKoalaProjectAgent(ctx.deps.prisma, scope, { practiceId, botId });
  for (const teamId of change.removeTeams)
    await removeKoalaProjectAgent(ctx.deps.prisma, scope, { practiceId, teamId });
}

async function resolveAgents(
  ctx: RunContext,
  names: {
    addAgents?: string[];
    removeAgents?: string[];
    addTeams?: string[];
    removeTeams?: string[];
  },
) {
  const parts = await Promise.all([
    agentIds(ctx, names.addAgents ?? []),
    agentIds(ctx, names.removeAgents ?? []),
    teamIds(ctx, names.addTeams ?? []),
    teamIds(ctx, names.removeTeams ?? []),
  ]);
  for (const part of parts) if ("error" in part) return part;
  const [addAgents, removeAgents, addTeams, removeTeams] = parts.map((part) =>
    "ids" in part ? part.ids : [],
  ) as [string[], string[], string[], string[]];
  return { addAgents, removeAgents, addTeams, removeTeams };
}

export const koalaProjectTools: ToolHandlers = {
  async [KOALA_PROJECT_CREATE_TOOL](ctx, call) {
    if (await koalaProjectRefusal(ctx, KOALA_PROJECT_CREATE_TOOL))
      return call.finish({ error: NOT_PERSON });
    const parsed = KoalaProjectCreateInputSchema.safeParse(call.args);
    if (!parsed.success) return call.finish({ error: "name is required; due_date is YYYY-MM-DD." });
    const input = parsed.data;
    const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
    const agents = await resolveAgents(ctx, { addAgents: input.agents, addTeams: input.teams });
    if ("error" in agents) return call.finish(agents);
    try {
      return await koalaAsPerson(scope, async () => {
        const prisma = ctx.deps.prisma;
        const client = input.client ? await clientId(prisma, scope.spaceId, input.client) : null;
        const created = await createKoalaPractice(prisma, scope, {
          title: input.name,
          ...(client ? { clientId: client } : input.client ? { clientName: input.client } : {}),
          stage: input.stage,
          dueDate: input.due_date || null,
        });
        await assign(ctx, created.id, agents);
        const project = await getKoalaProject(prisma, scope, created.id);
        const failed = await people(prisma, scope, project, input.people ?? [], []);
        const final = await getKoalaProject(prisma, scope, created.id);
        return call.finish({
          created: true,
          projectId: final.id,
          ...(failed ? { warning: failed.error } : {}),
          say: `Ho creato il progetto ${describe(final)}. Lo trovi nella barra laterale, sezione Progetti; la sua cartella di memoria è ${final.memoryFolder}/.`,
        });
      });
    } catch (error) {
      return call.finish(explain(error));
    }
  },
  async [KOALA_PROJECT_UPDATE_TOOL](ctx, call) {
    if (await koalaProjectRefusal(ctx, KOALA_PROJECT_UPDATE_TOOL))
      return call.finish({ error: NOT_PERSON });
    const parsed = KoalaProjectUpdateInputSchema.safeParse(call.args);
    if (!parsed.success)
      return call.finish({ error: "project is required; due_date is YYYY-MM-DD." });
    const input = parsed.data;
    const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
    const agents = await resolveAgents(ctx, {
      addAgents: input.add_agents,
      removeAgents: input.remove_agents,
      addTeams: input.add_teams,
      removeTeams: input.remove_teams,
    });
    if ("error" in agents) return call.finish(agents);
    try {
      return await koalaAsPerson(scope, async () => {
        const prisma = ctx.deps.prisma;
        const found = await findProject(ctx, input.project);
        if ("error" in found) return call.finish(found);
        const { project } = found;
        if (input.name !== undefined || input.stage !== undefined || input.due_date !== undefined)
          await updateKoalaProject(prisma, scope, {
            practiceId: project.id,
            ...(input.name !== undefined ? { title: input.name } : {}),
            ...(input.stage !== undefined ? { stage: input.stage } : {}),
            ...(input.due_date !== undefined ? { dueDate: input.due_date || null } : {}),
          });
        await assign(ctx, project.id, agents);
        const failed = await people(
          prisma,
          scope,
          await getKoalaProject(prisma, scope, project.id),
          input.add_people ?? [],
          input.remove_people ?? [],
        );
        if (failed) return call.finish(failed);
        const final = await getKoalaProject(prisma, scope, project.id);
        return call.finish({ updated: true, say: `Il progetto ora è ${describe(final)}.` });
      });
    } catch (error) {
      return call.finish(explain(error));
    }
  },
  async [KOALA_PROJECT_MOVE_CHAT_TOOL](ctx, call) {
    if (await koalaProjectRefusal(ctx, KOALA_PROJECT_MOVE_CHAT_TOOL))
      return call.finish({ error: NOT_PERSON });
    const parsed = KoalaProjectMoveChatInputSchema.safeParse(call.args);
    if (!parsed.success) return call.finish({ error: "Pass project or out_of_projects." });
    const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
    try {
      return await koalaAsPerson(scope, async () => {
        const target = parsed.data.project ? await findProject(ctx, parsed.data.project) : null;
        if (target && "error" in target) return call.finish(target);
        await moveKoalaChatToProject(ctx.deps.prisma, scope, {
          threadId: ctx.run.threadId,
          practiceId: target?.project.id ?? null,
        });
        return call.finish({
          moved: true,
          say: target
            ? `Ho spostato questa chat nel progetto «${target.project.title}».`
            : "Ho tolto questa chat dai progetti.",
        });
      });
    } catch (error) {
      return call.finish(explain(error));
    }
  },
};
