import type { ConnectorTool } from "@rakazo/adapter-kit";
import type { MessageBlock } from "@rakazo/contracts";
import {
  KOALA_CHAT_AGENT_ADD_TOOL,
  KOALA_CHAT_AGENT_REMOVE_TOOL,
  KoalaChatAgentAddInputSchema,
  KoalaChatAgentRemoveInputSchema,
} from "@rakazo/contracts";
import { ClientError, nextBotMessageHop } from "@rakazo/core";
import {
  appendEventInTransaction,
  createKoalaAgentTeamsService,
  createKoalaChatsService,
  createThreadMessageInTransaction,
  IsolationError,
  KoalaChatAgentRefusedError,
  koalaJohnnyWrote,
  koalaVisibleBots,
  runAsSystem,
  THREAD_LOCK_TRANSACTION_OPTIONS,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { z } from "zod";
import type { RunContext } from "./runs/assembly/run-context.js";
import { runLeaseFor } from "./runs/assembly/run-messages.js";
import type { ToolHandlers } from "./runs/tools/run-tool-gate.js";
import { refusal } from "./runs/turn/tool-refusal.js";
import { wakeRun } from "./runs/wakeups/wake-run.js";

/**
 * Koala fork, agenti nella chat (21/11/2026), decision of the owner. «L'informativa privacy
 * fagliela fare a Legale», written in a private chat with another agent, was refused: a private
 * chat is never forwarded to another agent's conversation. Now, on the person's explicit request
 * in their own message, the agent adds the other agent to THIS chat and hands it the request
 * here. Only the chat's owner, only agents they can use and that everyone who sees the chat can
 * use; outside content asks the person every time (run-tool-gate.ts). Nothing leaves the chat.
 */
export const koalaChatAgentDefinitions: ConnectorTool[] = [
  {
    name: KOALA_CHAT_AGENT_ADD_TOOL,
    description:
      "Add another agent of this space, or a whole team (team), to this chat and hand it the request here, when the person asks in their message to involve it (e.g. «fagliela fare a Legale»). agent or team: exact name; request: what it should do. Nothing leaves this chat; never use message_bot for it.",
    inputSchema: z.toJSONSchema(KoalaChatAgentAddInputSchema, { io: "input" }),
  },
  {
    name: KOALA_CHAT_AGENT_REMOVE_TOOL,
    description:
      "Remove an agent or a team (team) added to this chat, when the person asks. Exact name.",
    inputSchema: z.toJSONSchema(KoalaChatAgentRemoveInputSchema, { io: "input" }),
  },
];

const NAMES = new Set<string>([KOALA_CHAT_AGENT_ADD_TOOL, KOALA_CHAT_AGENT_REMOVE_TOOL]);
const NOT_PERSON =
  "Solo la persona della chat, con un suo messaggio, può chiedere di aggiungere o togliere un agente. Dille che cosa serve e chiedile di chiederlo lei.";
const NOT_HERE =
  "Un agente si aggiunge solo alla chat di una persona con te, non a un gruppo o alla tua chat di lavoro. Dillo alla persona.";

/** Before any approval: the person's own message in this chat, in their chat with this agent. */
export async function koalaChatAgentRefusal(ctx: RunContext, name: string) {
  if (!NAMES.has(name)) return null;
  const { run, thread, bot } = ctx;
  if (!ctx.source.ownerStartedRun || run.trigger === "routine" || run.trigger === "messaging")
    return refusal("koala_chat_agent_not_person", NOT_PERSON);
  const sourceMessageId = run.sourceMessageId;
  if (!sourceMessageId) return refusal("koala_chat_agent_not_person", NOT_PERSON);
  const source = await ctx.deps.prisma.message.findFirst({
    where: { id: sourceMessageId, threadId: run.threadId, role: "user", authorUserId: run.userId },
    select: { id: true },
  });
  if (!source || (await koalaJohnnyWrote(ctx.deps.prisma, sourceMessageId)))
    return refusal("koala_chat_agent_not_person", NOT_PERSON);
  if (thread.groupId) return refusal("koala_chat_agent_not_here", NOT_HERE);
  // Koala fork, team: in a team's chat its current leader is the chat's agent.
  if (
    thread.botId !== bot.id &&
    (await createKoalaChatsService(ctx.deps.prisma)
      .leaderOf({ spaceId: run.spaceId, userId: run.userId }, run.threadId)
      .catch(() => null)) !== bot.id
  )
    return refusal("koala_chat_agent_not_here", NOT_HERE);
  return null;
}

const same = (a: string, b: string) =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
const listText = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names.at(-1)}` : (names[0] ?? "");

/** One agent of the space the person can use, by exact name (any case) or id. */
async function personAgent(ctx: RunContext, value: string) {
  const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
  const bots = await runAsSystem("Koala chat agents: the agents of the turn's space", () =>
    ctx.deps.prisma.bot.findMany({
      where: { spaceId: scope.spaceId, archivedAt: null },
      select: { id: true, name: true },
    }),
  );
  const visible = await runAsSystem("Koala chat agents: the agents the person can use", () =>
    koalaVisibleBots(ctx.deps.prisma, scope, bots),
  );
  const matches = visible.filter((bot) => bot.id === value || same(bot.name, value));
  if (matches.length > 1)
    return { error: `Più agenti si chiamano «${value}»: chiedi alla persona quale.` };
  return (
    matches[0] ?? {
      error: `Nello spazio non c'è nessun agente «${value}» che la persona possa usare. Dillo alla persona e chiedi come procedere.`,
    }
  );
}

async function peopleNames(ctx: RunContext, userIds: readonly string[]) {
  const rows = await runAsSystem("Koala chat agents: who cannot use the agent", () =>
    ctx.deps.prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: { name: true } }),
  );
  return rows.map((row) => row.name);
}

/** Koala fork, team: one team of the space the person can use whole, by exact name or id. */
async function personTeam(ctx: RunContext, value: string) {
  const { teams } = await createKoalaAgentTeamsService(ctx.deps.prisma).list({
    spaceId: ctx.run.spaceId,
    userId: ctx.run.userId,
  });
  const matches = teams.filter((team) => team.id === value || same(team.name, value));
  if (matches.length === 1 && matches[0]) return matches[0];
  return {
    error: `Nello spazio non c'è nessun team «${value}» che la persona possa usare. Dillo alla persona e chiedi come procedere.`,
  };
}

/** A failure the person should hear about, in Italian, or the error to rethrow. */
async function refused(ctx: RunContext, agent: string, error: unknown) {
  if (error instanceof KoalaChatAgentRefusedError) {
    const names = await peopleNames(ctx, error.userIds);
    return {
      error: `Non ho aggiunto ${agent}: questa chat la vede anche ${listText(names)}, che non può usare ${agent}. Dillo alla persona: può dare l'accesso a ${agent} o aprire una chat solo sua con ${agent}.`,
    };
  }
  if (error instanceof IsolationError)
    return { error: `Non ho aggiunto ${agent}: non è un agente che la persona può usare qui.` };
  if (error instanceof ClientError && error.kind === "FORBIDDEN")
    return {
      error:
        "Solo chi ha aperto questa chat può aggiungere o togliere agenti. Dillo alla persona e chiedi come procedere.",
    };
  throw error;
}

/** The request goes to the added agent in this chat, as a visible handoff it answers here. */
async function handOff(
  ctx: RunContext,
  agent: { id: string; name: string },
  text: string,
  key: string,
) {
  const { deps, run } = ctx;
  const deliveryKey = `koala-chat-agent:${key}`;
  const committed = await deps.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM threads WHERE id=${run.threadId} FOR UPDATE`;
    // A replayed call finds its handoff already recorded; its run was woken then.
    const existing = await tx.message.findUnique({
      where: { threadId_clientNonce: { threadId: run.threadId, clientNonce: deliveryKey } },
      select: { id: true },
    });
    if (existing) return { runId: null, eventSeq: null };
    const blocks: MessageBlock[] = [
      {
        kind: "handoff",
        fromBotId: run.botId,
        toBotId: agent.id,
        text,
        hop: nextBotMessageHop(undefined),
      },
    ];
    const message = await createThreadMessageInTransaction(tx, {
      threadId: run.threadId,
      role: "bot",
      blocks,
      botId: run.botId,
      runId: run.id,
      clientNonce: deliveryKey,
      lease: runLeaseFor(deps, run.id),
    });
    const task = await tx.task.create({
      data: {
        spaceId: run.spaceId,
        botId: agent.id,
        threadId: run.threadId,
        userId: run.userId,
        prompt: text,
        status: "queued",
      },
    });
    // The added agent answers the person's own message: their request, in their chat.
    const next = await tx.run.create({
      data: {
        spaceId: run.spaceId,
        botId: agent.id,
        threadId: run.threadId,
        taskId: task.id,
        userId: run.userId,
        status: "queued",
        trigger: "follow_up",
        sourceMessageId: run.sourceMessageId,
      },
    });
    const event = await appendEventInTransaction(tx, {
      spaceId: run.spaceId,
      threadId: run.threadId,
      botId: run.botId,
      runId: run.id,
      lease: runLeaseFor(deps, run.id),
      type: "thread.message.created",
      payload: { messageId: message.id, seq: message.seq, role: "bot", blocks },
    });
    return { runId: next.id, eventSeq: event.seq };
  }, THREAD_LOCK_TRANSACTION_OPTIONS);
  if (committed.eventSeq !== null)
    await deps.events.notify(run.threadId, committed.eventSeq).catch((error) => {
      getLogger().error("koala chat agent handoff notification", error);
    });
  if (committed.runId) await wakeRun(deps.jobs, committed.runId);
}

/** Koala fork, team: the whole team joins this chat; its leader gets the request here. */
async function addTeam(ctx: RunContext, value: string, request: string, key: string) {
  const team = await personTeam(ctx, value);
  if ("error" in team) return team;
  const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
  let added: Awaited<ReturnType<ReturnType<typeof createKoalaChatsService>["addTeam"]>>;
  try {
    added = await createKoalaChatsService(ctx.deps.prisma).addTeam(scope, {
      threadId: ctx.run.threadId,
      teamId: team.id,
    });
  } catch (error) {
    return refused(ctx, `il team ${team.name}`, error);
  }
  if (added.eventSeq !== null)
    await ctx.deps.events.notify(ctx.run.threadId, added.eventSeq).catch((error) => {
      getLogger().error("koala chat team note notification", error);
    });
  const leader = team.members.find((member) => member.id === team.leaderBotId);
  if (leader && leader.id !== ctx.bot.id) await handOff(ctx, leader, request, key);
  return {
    added: added.added,
    team: team.name,
    say: `${added.added ? `Ho aggiunto il team ${team.name} a questa chat` : `Il team ${team.name} è già in questa chat`}${leader && leader.id !== ctx.bot.id ? ` e ho passato la richiesta a ${leader.name}, il suo capo: risponde qui` : ""}. Gli altri agenti del team rispondono se li nomini.`,
    note: "End this turn without doing the request yourself; the team answers in this chat.",
  };
}

async function removeTeam(ctx: RunContext, value: string) {
  const team = await personTeam(ctx, value);
  if ("error" in team) return team;
  try {
    const removed = await createKoalaChatsService(ctx.deps.prisma).removeTeam(
      { spaceId: ctx.run.spaceId, userId: ctx.run.userId },
      { threadId: ctx.run.threadId, teamId: team.id },
    );
    if (removed.eventSeq !== null)
      await ctx.deps.events.notify(ctx.run.threadId, removed.eventSeq).catch((error) => {
        getLogger().error("koala chat team note notification", error);
      });
    return removed.removed
      ? { removed: true, team: team.name, say: `Ho tolto il team ${team.name} da questa chat.` }
      : { error: `Il team ${team.name} non è fra quelli aggiunti a questa chat.` };
  } catch (error) {
    return refused(ctx, `il team ${team.name}`, error);
  }
}

export const koalaChatAgentTools: ToolHandlers = {
  async [KOALA_CHAT_AGENT_ADD_TOOL](ctx, call) {
    if (await koalaChatAgentRefusal(ctx, KOALA_CHAT_AGENT_ADD_TOOL))
      return call.finish({ error: NOT_PERSON });
    const parsed = KoalaChatAgentAddInputSchema.safeParse(call.args);
    if (!parsed.success)
      return call.finish({
        error: "agent or team, and request, are required (request at most 8000 characters).",
      });
    if (parsed.data.team)
      return call.finish(await addTeam(ctx, parsed.data.team, parsed.data.request, call.effectKey));
    const agent = await personAgent(ctx, parsed.data.agent ?? "");
    if ("error" in agent) return call.finish(agent);
    const scope = { spaceId: ctx.run.spaceId, userId: ctx.run.userId };
    let added: Awaited<ReturnType<ReturnType<typeof createKoalaChatsService>["addAgent"]>>;
    try {
      added = await createKoalaChatsService(ctx.deps.prisma).addAgent(scope, {
        threadId: ctx.run.threadId,
        botId: agent.id,
      });
    } catch (error) {
      return call.finish(await refused(ctx, agent.name, error));
    }
    if (added.eventSeq !== null)
      await ctx.deps.events.notify(ctx.run.threadId, added.eventSeq).catch((error) => {
        getLogger().error("koala chat agent note notification", error);
      });
    await handOff(ctx, agent, parsed.data.request, call.effectKey);
    return call.finish({
      added: added.added,
      agent: agent.name,
      say: `${added.added ? `Ho aggiunto ${agent.name} a questa chat` : `${agent.name} è già in questa chat`} e gli ho passato la richiesta: risponde qui.`,
      note: "End this turn without doing the request yourself; the added agent answers in this chat.",
    });
  },
  async [KOALA_CHAT_AGENT_REMOVE_TOOL](ctx, call) {
    if (await koalaChatAgentRefusal(ctx, KOALA_CHAT_AGENT_REMOVE_TOOL))
      return call.finish({ error: NOT_PERSON });
    const parsed = KoalaChatAgentRemoveInputSchema.safeParse(call.args);
    if (!parsed.success) return call.finish({ error: "agent or team is required." });
    if (parsed.data.team) return call.finish(await removeTeam(ctx, parsed.data.team));
    const agent = await personAgent(ctx, parsed.data.agent ?? "");
    if ("error" in agent) return call.finish(agent);
    try {
      const removed = await createKoalaChatsService(ctx.deps.prisma).removeAgent(
        { spaceId: ctx.run.spaceId, userId: ctx.run.userId },
        { threadId: ctx.run.threadId, botId: agent.id },
      );
      if (removed.eventSeq !== null)
        await ctx.deps.events.notify(ctx.run.threadId, removed.eventSeq).catch((error) => {
          getLogger().error("koala chat agent note notification", error);
        });
      return call.finish(
        removed.removed
          ? { removed: true, agent: agent.name, say: `Ho tolto ${agent.name} da questa chat.` }
          : { error: `${agent.name} non è fra gli agenti aggiunti a questa chat.` },
      );
    } catch (error) {
      return call.finish(await refused(ctx, agent.name, error));
    }
  },
};
