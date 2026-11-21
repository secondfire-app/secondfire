import type { ConnectorTool } from "@rakazo/adapter-kit";
import {
  KOALA_TEAM_CREATE_TOOL,
  KOALA_TEAM_UPDATE_TOOL,
  KoalaTeamCreateInputSchema,
  KoalaTeamUpdateInputSchema,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import {
  createKoalaAgentTeamsService,
  IsolationError,
  KoalaTeamRefusedError,
  koalaJohnnyWrote,
  koalaVisibleBots,
  runAsSystem,
} from "@rakazo/db";
import { z } from "zod";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolHandlers } from "./runs/tools/run-tool-gate.js";
import { refusal } from "./runs/turn/tool-refusal.js";

/**
 * Koala fork, team (21/11/2026), proposal approved by the owner: a team is like an agent made of
 * agents, with a leader. The agent creates or changes one only on the person's explicit request,
 * with that person's permissions (the service checks them: owner and administrators create; they
 * and who created it change it). Outside content asks every time (run-tool-gate.ts).
 */
export const koalaTeamDefinitions: ConnectorTool[] = [
  {
    name: KOALA_TEAM_CREATE_TOOL,
    description:
      "Create a team: a department of agents with a name and a leader among them, like «Sito web» with Coordinatore, Designer and Sviluppatore. Only when the person asks. agents and leader: exact agent names. A team has its own chats, where the leader answers and the others when named.",
    inputSchema: z.toJSONSchema(KoalaTeamCreateInputSchema, { io: "input" }),
  },
  {
    name: KOALA_TEAM_UPDATE_TOOL,
    description:
      "Rename a team, add or remove its agents, or change its leader. Only when the person asks. team: its exact name; add, remove, leader: exact agent names.",
    inputSchema: z.toJSONSchema(KoalaTeamUpdateInputSchema, { io: "input" }),
  },
];

const NAMES = new Set<string>([KOALA_TEAM_CREATE_TOOL, KOALA_TEAM_UPDATE_TOOL]);
const NOT_PERSON =
  "Solo la persona, con un suo messaggio, può chiedere di creare o cambiare un team. Dille che cosa serve e chiedile di chiederlo lei.";

/** Before any approval: only a turn the person started with their own message. */
export async function koalaTeamRefusal(ctx: RunContext, name: string) {
  if (!NAMES.has(name)) return null;
  if (
    !ctx.source.ownerStartedRun ||
    ctx.run.trigger === "routine" ||
    ctx.run.trigger === "messaging"
  )
    return refusal("koala_team_not_person", NOT_PERSON);
  const sourceMessageId = ctx.run.sourceMessageId;
  if (sourceMessageId && (await koalaJohnnyWrote(ctx.deps.prisma, sourceMessageId)))
    return refusal("koala_team_not_person", NOT_PERSON);
  return null;
}

const same = (a: string, b: string) =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** Agents of the space the person can use, by exact name (any case) or id. */
async function agentIds(ctx: RunContext, values: readonly string[]) {
  const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
  const bots = await runAsSystem("Koala teams: the agents the turn's person can use", async () =>
    koalaVisibleBots(
      ctx.deps.prisma,
      scope,
      await ctx.deps.prisma.bot.findMany({
        where: { spaceId: scope.spaceId, archivedAt: null },
        select: { id: true, name: true },
      }),
    ),
  );
  const ids: string[] = [];
  for (const value of values) {
    const matches = bots.filter((bot) => bot.id === value || same(bot.name, value));
    if (matches.length !== 1 || !matches[0])
      return {
        error:
          matches.length > 1
            ? `Più agenti si chiamano «${value}»: chiedi alla persona quale.`
            : `Nello spazio non c'è nessun agente «${value}» che la persona possa usare.`,
      };
    ids.push(matches[0].id);
  }
  return ids;
}

function explain(error: unknown) {
  if (error instanceof KoalaTeamRefusedError)
    return {
      error:
        "Non ho cambiato il team: qualcuno che legge una sua chat non potrebbe usare gli agenti nuovi. Dillo alla persona e chiedi come procedere.",
    };
  if (error instanceof ClientError)
    return {
      error: `Non ho fatto il team: ${error.message}. Dillo alla persona e chiedi come procedere.`,
    };
  if (error instanceof IsolationError)
    return { error: "Non ho fatto il team: la persona non può usare tutti quegli agenti." };
  throw error;
}

export const koalaTeamTools: ToolHandlers = {
  async [KOALA_TEAM_CREATE_TOOL](ctx, call) {
    if (await koalaTeamRefusal(ctx, KOALA_TEAM_CREATE_TOOL))
      return call.finish({ error: NOT_PERSON });
    const parsed = KoalaTeamCreateInputSchema.safeParse(call.args);
    if (!parsed.success)
      return call.finish({ error: "name, agents (1 to 10) and leader are required." });
    const members = await agentIds(ctx, parsed.data.agents);
    if ("error" in members) return call.finish(members);
    const leader = await agentIds(ctx, [parsed.data.leader]);
    if ("error" in leader) return call.finish(leader);
    try {
      const team = await createKoalaAgentTeamsService(ctx.deps.prisma).create(
        { spaceId: ctx.run.spaceId, userId: ctx.run.userId },
        { name: parsed.data.name, botIds: members, leaderBotId: leader[0]! },
      );
      const leaderName = team.members.find((member) => member.id === team.leaderBotId)?.name;
      return call.finish({
        created: true,
        teamId: team.id,
        say: `Ho creato il team «${team.name}» con ${team.members.map((member) => member.name).join(", ")}; capo: ${leaderName}. Lo trovi nella barra laterale, sezione Team.`,
      });
    } catch (error) {
      return call.finish(explain(error));
    }
  },
  async [KOALA_TEAM_UPDATE_TOOL](ctx, call) {
    if (await koalaTeamRefusal(ctx, KOALA_TEAM_UPDATE_TOOL))
      return call.finish({ error: NOT_PERSON });
    const parsed = KoalaTeamUpdateInputSchema.safeParse(call.args);
    if (!parsed.success) return call.finish({ error: "team is required." });
    const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
    const service = createKoalaAgentTeamsService(ctx.deps.prisma);
    const team = (await service.list(scope)).teams.find(
      (row) => row.id === parsed.data.team || same(row.name, parsed.data.team),
    );
    if (!team) return call.finish({ error: `Nessun team «${parsed.data.team}» nello spazio.` });
    const add = await agentIds(ctx, parsed.data.add ?? []);
    if ("error" in add) return call.finish(add);
    const remove = await agentIds(ctx, parsed.data.remove ?? []);
    if ("error" in remove) return call.finish(remove);
    const leader = parsed.data.leader ? await agentIds(ctx, [parsed.data.leader]) : [];
    if ("error" in leader) return call.finish(leader);
    const members = [...new Set([...team.members.map((member) => member.id), ...add])].filter(
      (id) => !remove.includes(id),
    );
    try {
      const changed = await service.update(scope, {
        teamId: team.id,
        ...(parsed.data.name ? { name: parsed.data.name } : {}),
        ...(add.length || remove.length ? { botIds: members } : {}),
        ...(leader[0] ? { leaderBotId: leader[0] } : {}),
      });
      const leaderName = changed.members.find((member) => member.id === changed.leaderBotId)?.name;
      return call.finish({
        updated: true,
        say: `Il team «${changed.name}» ora ha ${changed.members.map((member) => member.name).join(", ")}; capo: ${leaderName}.`,
      });
    } catch (error) {
      return call.finish(explain(error));
    }
  },
};
