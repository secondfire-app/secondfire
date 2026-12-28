import type { AgentRunRequest } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import { loadMessageAuthor, recordAuditEvent, runAsSystem, runAsTenant } from "@secondfire/db";
import { chatContent } from "../chat/content.js";
import type { PilotActor } from "../data-levels.js";
import { pilotMemoryRunAllowed } from "../memory/turn-tools.js";
import type { JohnnyChat, JohnnyEvents } from "./cases.js";
import { changed, chatReadable, openCase } from "./cases.js";
import { johnnyEnabled } from "./protocol.js";
import { johnnyTeachingInstructions } from "./teaching.prompt.js";
import { johnnyCallInput, johnnyCallTool } from "./turn-tools.tool-definition.js";

import { johnnyTurnAuthor } from "./wake.js";

const summaries = {
  rifiuto: "L’agente chiede una diagnosi per un rifiuto.",
  errore: "L’agente segnala un errore.",
  funzione_non_disponibile: "L’agente segnala una funzione indisponibile.",
};

export async function withJohnnyTurn(
  prisma: PrismaClient,
  events: JohnnyEvents | undefined,
  request: AgentRunRequest,
  actor: PilotActor,
  room?: { practice: boolean; check: () => Promise<void>; hasOutsideContent: () => boolean },
) {
  if (!johnnyEnabled() || room?.practice) return { request };
  const target: JohnnyChat = { kind: room ? "room" : "native", id: request.threadId };
  if (!room && !(await pilotMemoryRunAllowed(prisma, actor, request))) return { request };
  const lessons = await runAsTenant(actor, async () => {
    const rows = await prisma.$queryRaw<{ id: string; teaching: string; at: Date }[]>`
      SELECT id, teaching, approved_at AS at FROM secondfire_johnny_cases
      WHERE space_id = ${actor.spaceId} AND requester_id = ${actor.userId}
        AND caller_bot_id = ${request.botId} AND approved_at IS NOT NULL AND teaching IS NOT NULL
        AND CASE WHEN ${target.kind} = 'room' THEN room_id::text ELSE thread_id END = ${target.id}
      ORDER BY approved_at DESC LIMIT 5
    `;
    return Promise.all(
      rows.map(async ({ id, teaching, at }) => ({
        date: at.toISOString().slice(0, 10),
        text: (
          await chatContent(prisma, actor).open(
            "koala_johnny_teaching",
            id,
            actor.spaceId,
            teaching,
          )
        ).slice(0, 800),
      })),
    );
  });
  const instructions = lessons.length
    ? [request.instructions, johnnyTeachingInstructions, JSON.stringify(lessons)].join("\n\n")
    : request.instructions;
  let toolsUsed = false;
  let caseId: string | undefined;
  const johnnyReply = await johnnyTurnAuthor(prisma, request.threadId, request.sourceMessageId);
  if (johnnyReply) return { request: { ...request, instructions } };
  const prepared = {
    ...request,
    instructions,
    tools: [...request.tools, johnnyCallTool],
    async executeTool(name, args, ...rest) {
      if (name !== johnnyCallTool.name) {
        toolsUsed = true;
        return request.executeTool?.(name, args, ...rest);
      }
      const input = johnnyCallInput.safeParse(args);
      if (!input.success) return { error: "Indica solo la categoria del problema." };
      await room?.check();
      const id = await runAsTenant(actor, async () => {
        if (!(await chatReadable(prisma, target))) return undefined;
        const author = await loadMessageAuthor(prisma, actor.userId);
        if (!author) return undefined;
        return openCase(prisma, prisma, { ...actor, name: author.name }, target, {
          kind: "agent",
          text: summaries[input.data.problem],
          source: `agent:${request.runId}`,
          botId: request.botId,
          // A fast reply can arrive while the turn is still choosing tools.
          needsApproval: true,
        });
      });
      if (id) {
        caseId = id;
        if (events) await changed(events, actor);
        await recordAuditEvent({
          action: "secondfire.johnny.call",
          actor: { type: "user", id: actor.userId },
          spaceId: actor.spaceId,
          threadId: request.threadId,
          runId: request.runId,
          target: { type: "johnny_case", id },
          outcome: "success",
        });
      }
      return { ricevuto: true };
    },
  } satisfies AgentRunRequest;
  return {
    request: prepared,
    async finish() {
      if (
        !room ||
        !caseId ||
        toolsUsed ||
        room.hasOutsideContent() ||
        request.currentTurnImages?.length ||
        request.history.some((entry) => entry.images?.length || entry.transcript)
      )
        return;
      await room.check();
      await runAsSystem(
        "approve a Johnny lesson after a completed room turn without external input",
        () =>
          prisma.$executeRaw`
          UPDATE secondfire_johnny_cases SET needs_approval = false,
            approved_at = CASE WHEN teaching IS NOT NULL THEN COALESCE(approved_at, statement_timestamp()) END
          WHERE id = ${caseId}::uuid AND space_id = ${actor.spaceId} AND requester_id = ${actor.userId}
            AND room_id = ${target.id}::uuid AND caller_bot_id = ${request.botId} AND source_key = ${`agent:${request.runId}`}
            AND needs_approval
        `,
      );
      if (events) await changed(events, actor);
    },
  };
}
