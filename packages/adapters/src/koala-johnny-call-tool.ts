import type { ConnectorTool } from "@rakazo/adapter-kit";
import { KOALA_JOHNNY_CALL_TOOL, KoalaJohnnyCallInputSchema } from "@rakazo/contracts";
import {
  KoalaJohnnyChatWaitError,
  KoalaJohnnyLimitError,
  KoalaJohnnyLoopError,
  koalaJohnnyAnnounceStatus,
  koalaJohnnyBridgeConnected,
  koalaJohnnyChatWaiting,
  koalaJohnnyPassCase,
  koalaJohnnyWrote,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { z } from "zod";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolHandlers } from "./runs/tools/run-tool-gate.js";
import { refusal } from "./runs/turn/tool-refusal.js";

/**
 * Koala fork, Johnny (20/11/2026), third step: every agent knows who Johnny is and calls him with
 * one small tool. The case reaches the direction's bridge like a person's «@Johnny», marked as
 * coming from the agent. The database limits it (one call per chat every 10 minutes, never in
 * answer to Johnny); the tool gate asks the person first once outside content (a web page, an
 * email, a file, a tool result) entered the turn, so such content cannot make the agent call.
 */
export const koalaJohnnyCallDefinition: ConnectorTool = {
  name: KOALA_JOHNNY_CALL_TOOL,
  description:
    "Chiama Johnny, l'assistenza tecnica di Koala: errore che non sai risolvere, funzione che non va, problema dell'app. problem: il problema; evidence: prove (errore, ora, tentativi); links: indirizzi utili. Una volta per chat ogni 10 minuti, mai in risposta a Johnny.",
  inputSchema: z.toJSONSchema(KoalaJohnnyCallInputSchema, { io: "input" }),
};

const ANSWERS_JOHNNY =
  "Questo turno risponde a un messaggio di Johnny: non chiamarlo di nuovo. Leggi la sua risposta, rispondi se serve e salva nella tua memoria quello che hai imparato.";

const CHAT_WAIT =
  "Johnny è già stato chiamato da questa chat negli ultimi 10 minuti: non chiamarlo di nuovo, aspetta la sua risposta.";

/**
 * Koala fork, lo stato di Johnny si vede (22/11/2026): the true state of the call, for the agent.
 * The case always arrived; whether the direction's bridge is connected now is said as it is, so
 * the agent never promises a quick answer nobody is there to give.
 */
export const KOALA_JOHNNY_CALL_CONNECTED = "ricevuto, la regia è collegata";
export const KOALA_JOHNNY_CALL_NOT_CONNECTED = "ricevuto, la regia non è collegata adesso";

async function callState(ctx: RunContext, caseId: string, announce: boolean) {
  try {
    if (announce) {
      // The people of the chat see the same line as for a person's «@Johnny».
      const announced = await koalaJohnnyAnnounceStatus(ctx.deps.prisma, ctx.run.spaceId, caseId);
      if (announced) await ctx.deps.events.notify(announced.threadId, announced.seq);
    }
  } catch (error) {
    getLogger().error("koala johnny status not announced to the chat", error);
  }
  const connected = await koalaJohnnyBridgeConnected(ctx.deps.prisma, ctx.run.spaceId).catch(
    () => false,
  );
  return connected
    ? { state: KOALA_JOHNNY_CALL_CONNECTED, connected, wait: "risponde in questa chat." }
    : {
        state: KOALA_JOHNNY_CALL_NOT_CONNECTED,
        connected,
        wait: "il messaggio resta in coda e risponde in questa chat appena torna.",
      };
}

/** Where the call comes from, as the direction reads it in one line. */
function callContext(ctx: RunContext, evidence?: string, links?: string[]) {
  const chat = ctx.thread.groupId ? "un gruppo" : `chat di ${ctx.bot.name}`;
  return [
    chat,
    evidence ? `prove: ${evidence}` : undefined,
    links?.length ? `link: ${links.join(" ")}` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Before any approval: a turn that answers Johnny never calls him, so the person is not asked to
 * allow a call that would be refused anyway. The handler and the database check it again.
 */
export async function koalaJohnnyCallRefusal(ctx: RunContext, name: string) {
  if (name !== KOALA_JOHNNY_CALL_TOOL) return null;
  const sourceMessageId = ctx.run.sourceMessageId;
  if (sourceMessageId && (await koalaJohnnyWrote(ctx.deps.prisma, sourceMessageId)))
    return refusal("koala_johnny_answers_johnny", ANSWERS_JOHNNY);
  // Collaudo 21/11/2026: nor is the person asked to allow a call the 10 minutes would refuse.
  if (await koalaJohnnyChatWaiting(ctx.deps.prisma, ctx.run.spaceId, ctx.run.threadId))
    return refusal("koala_johnny_chat_wait", CHAT_WAIT);
  return null;
}

export const koalaJohnnyCallTools: ToolHandlers = {
  async [KOALA_JOHNNY_CALL_TOOL](ctx, call) {
    const input = KoalaJohnnyCallInputSchema.safeParse(call.args);
    if (!input.success)
      return call.finish({
        error:
          "problem is required (at most 600 characters); evidence at most 1000; links at most 5",
      });
    const sourceMessageId = ctx.run.sourceMessageId ?? null;
    if (sourceMessageId && (await koalaJohnnyWrote(ctx.deps.prisma, sourceMessageId)))
      return call.finish({ error: ANSWERS_JOHNNY });
    // The chat's last failed turn helps the direction; the agent's own evidence comes first.
    const turn = await ctx.deps.prisma.run.findFirst({
      where: { threadId: ctx.run.threadId, status: "failed" },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true, error: true },
    });
    try {
      const passed = await koalaJohnnyPassCase(ctx.deps.prisma, ctx.run, {
        kind: "agent",
        callerBotId: ctx.bot.id,
        chatThreadId: ctx.run.threadId,
        chatBotId: ctx.thread.botId,
        chatGroupId: ctx.thread.groupId,
        sourceRunRef: ctx.run.id,
        sourceMessageRef: sourceMessageId,
        summary: input.data.problem,
        checked: callContext(ctx, input.data.evidence, input.data.links),
        turnRunRef: turn?.id ?? null,
        turnAt: turn?.createdAt ?? null,
        turnError: turn?.error ?? null,
      });
      const state = await callState(ctx, passed.id, !passed.already);
      return call.finish(
        passed.already
          ? {
              called: true,
              already: true,
              caseId: passed.id,
              state: state.state,
              bridgeConnected: state.connected,
              say: `Johnny era già stato chiamato per questo messaggio: ${state.wait}`,
            }
          : {
              called: true,
              caseId: passed.id,
              state: state.state,
              bridgeConnected: state.connected,
              say: state.connected
                ? `Ho chiamato Johnny, l'assistenza tecnica di Koala: ${state.wait}`
                : `Ho chiamato Johnny, l'assistenza tecnica di Koala. Adesso non è collegato: ${state.wait}`,
            },
      );
    } catch (error) {
      if (error instanceof KoalaJohnnyLoopError) return call.finish({ error: ANSWERS_JOHNNY });
      if (error instanceof KoalaJohnnyChatWaitError) return call.finish({ error: CHAT_WAIT });
      if (error instanceof KoalaJohnnyLimitError)
        return call.finish({
          error:
            "Troppe chiamate a Johnny nell'ultima ora: dillo alla persona e riprova più tardi.",
        });
      throw error;
    }
  },
};
