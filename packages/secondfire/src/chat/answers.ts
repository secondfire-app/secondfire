import type { AgentRunRequest, AgentRuntime } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import {
  recordAuditEvent,
  recordUsage,
  runAsSystemInTransaction,
  runAsTenant,
} from "@secondfire/db";
import type { Hono } from "hono";
import * as z from "zod";
import {
  maximumDataLevel,
  PilotPermissionError,
  pilotModelLevelBlocked,
  runPilotChatModel,
} from "../data-levels.js";
import { followState } from "../johnny/cases.js";
import { johnnyEnabled } from "../johnny/protocol.js";
import { recordJohnnyRoomFailure } from "../johnny/review.js";
import { canUsePilotModel } from "../model-grants.js";
import { chatAnswerInstructions } from "./answer.prompt.js";
import { chatContent } from "./content.js";
import type { ChatActor, ChatDependencies, chatRequest } from "./http.js";
import { chatPath, found, parseBody, pathId, resourceId, textBody, uuid } from "./http.js";
import { roomMessages, visibleRoom } from "./rooms.js";
import { visibleSourceBody } from "./sources-routes.js";

type Choice = { botId: string; userId: string; modelId: string };
type Agent = { botId: string; name: string; role: string | null; leader: boolean };
const answerSchema = z.object({
  requestId: uuid,
  question: textBody,
  botId: resourceId.optional(),
  modelId: resourceId.optional(),
  sourceVersions: z.array(uuid).max(5).default([]),
  replyTo: uuid.optional(),
});

export async function practiceModel(prisma: PrismaClient, chatId: string) {
  const [row] = await prisma.$queryRaw<Choice[]>`
    SELECT bot_id AS "botId", payer_id AS "userId", model_id AS "modelId"
    FROM secondfire_pilot_practice_models WHERE chat_id = ${chatId}::uuid
  `;
  return row;
}

export function mountPilotAnswers(
  app: Hono,
  deps: ChatDependencies & { runtime: AgentRuntime },
  participant: ReturnType<typeof chatRequest>,
) {
  const { prisma } = deps;
  app.post(
    `${chatPath}/chats/:chat/answers`,
    participant(async (c, actor) => {
      const chatId = pathId(c, "chat");
      const room = await visibleRoom(prisma, chatId);
      const follow = johnnyEnabled()
        ? await followState(prisma, { id: chatId, kind: "room" })
        : undefined;
      if (follow?.table && !follow.acknowledged)
        throw new PilotPermissionError(
          "FORBIDDEN",
          "Conferma «Ho capito» prima di scrivere al tavolo.",
        );
      const input = await parseBody(c, answerSchema);
      const agents = await prisma.$queryRaw<
        Agent[]
      >`SELECT * FROM secondfire_pilot_chat_roster(${chatId}::uuid)`;
      const choice = room.practice
        ? await practiceModel(prisma, chatId)
        : { userId: actor.userId, botId: input.botId ?? agents[0]?.botId, modelId: input.modelId };
      if (!choice?.botId || !choice.modelId || (room.practice && (input.botId || input.modelId)))
        throw new PilotPermissionError(
          "FORBIDDEN",
          "Imposta un modello concesso allo spazio e all’agente.",
        );
      const { userId, botId, modelId } = choice;
      const agent = found(agents.find((entry) => entry.botId === botId));
      const payer = { spaceId: actor.spaceId, userId };
      const sourceIds = [...new Set(input.sourceVersions)];
      const sources = await Promise.all(
        sourceIds.map((id) => visibleSourceBody(prisma, actor, id, chatId)),
      );
      const history = await roomMessages(prisma, actor, chatId, 20);
      const parent = input.replyTo
        ? found((await roomMessages(prisma, actor, chatId, 1, input.replyTo))[0])
        : undefined;
      let level = maximumDataLevel([
        "privato",
        parent?.level ?? "privato",
        ...sources.map((source) => source.level),
        ...history.map((message) => message.level),
      ]);
      const access = new AbortController();
      const check = () =>
        runAsTenant(actor, async () => {
          await visibleRoom(prisma, chatId);
          if (room.practice) {
            const active = await practiceModel(prisma, chatId);
            if (active?.modelId !== modelId || active.botId !== botId || active.userId !== userId)
              throw new PilotPermissionError("FORBIDDEN", "Il modello della pratica è cambiato.");
          }
          const blocked = await runAsTenant(payer, () =>
            pilotModelLevelBlocked(prisma, payer.spaceId, level),
          );
          if (blocked) {
            await recordAuditEvent({
              action: "secondfire.model_call",
              actor: { type: "user", id: actor.userId },
              spaceId: actor.spaceId,
              target: { type: "model", id: modelId },
              metadata: { chatId, level, provider: "local" },
              outcome: "denied",
            });
            throw new PilotPermissionError(
              "FORBIDDEN",
              "Il livello dei dati blocca questo modello.",
            );
          }
        }).catch((error: unknown) => {
          if (error instanceof PilotPermissionError) access.abort(error);
          throw error;
        });
      await check();
      if (!(await canUsePilotModel(prisma, { ...payer, botId, modelId })))
        throw new PilotPermissionError("FORBIDDEN", "Il modello non è più concesso alla pratica.");
      const wirePrompt = JSON.stringify({
        agent: { name: agent.name, role: agent.role },
        question: input.question,
        replyTo: parent?.body,
        history: history.map(({ author, body }) => ({ author, body: body.slice(0, 1000) })),
        sources: sources.map((source, i) => ({
          citation: `[${i + 1}]`,
          name: source.name,
          text: source.body,
        })),
      });
      const id = input.requestId;
      const claimed = await prisma.$executeRaw`
      INSERT INTO secondfire_pilot_chat_answer_requests (id, chat_id, user_id)
      VALUES (${id}::uuid, ${chatId}::uuid, ${actor.userId}) ON CONFLICT DO NOTHING
    `;
      if (!claimed) {
        const [existing] = await prisma.$queryRaw<{ id: string }[]>`
        SELECT m.id FROM secondfire_pilot_chat_messages m JOIN secondfire_pilot_chat_answer_requests a ON a.id = m.id
        WHERE a.id = ${id}::uuid AND a.chat_id = ${chatId}::uuid AND a.user_id = ${actor.userId}
      `;
        if (existing) return c.json(existing);
        throw new PilotPermissionError("CONFLICT", "La richiesta è già stata ricevuta.");
      }

      const onUsage: NonNullable<AgentRunRequest["onUsage"]> = (event) =>
        runAsTenant(payer, async () => {
          await recordUsage(prisma, event, {
            ...payer,
            botId,
            operationId: id,
            operationKind: "answer",
          });
        });
      const signal = AbortSignal.any([
        access.signal,
        c.req.raw.signal,
        AbortSignal.timeout(30_000),
      ]);
      const citations = new Set(sourceIds);
      let outsideContent = Boolean(
        sources.length || history.some(({ citations }) => citations.length),
      );
      let answer: string | undefined;
      try {
        for await (const event of runPilotChatModel(
          deps.runtime,
          {
            actor,
            practice: room.practice,
            hasOutsideContent: () => outsideContent,
            level: () => level,
            check,
            onMemoryRead(sourceLevel, version) {
              outsideContent = true;
              level = maximumDataLevel([level, sourceLevel]);
              if (!version) return;
              citations.add(version);
              return `[${[...citations].indexOf(version) + 1}]`;
            },
          },
          {
            botId,
            threadId: chatId,
            runId: id,
            model: { provider: "local", id: modelId, maxTokens: 1024, billing: "organization" },
            instructions: chatAnswerInstructions,
            prompt: wirePrompt,
            history: [],
            tools: [],
            onUsage,
            allowSilentEmpty: true,
            usageOperationKind: "answer",
          },
          { ...payer, operationId: id, traceId: id, signal },
        )) {
          if (event.type === "usage" && !event.accounted) await onUsage(event);
          if (event.type === "done") answer = event.text?.trim();
        }
        signal.throwIfAborted();
        await check();
        if (!answer)
          throw new PilotPermissionError("CONFLICT", "L’agente non ha restituito una risposta.");
      } catch (error) {
        if (follow && !c.req.raw.signal.aborted)
          await recordJohnnyRoomFailure(prisma, actor, id).catch(() => undefined);
        throw error;
      }
      await saveAnswer(prisma, actor, chatId, {
        id,
        botId,
        name: agent.name,
        answer,
        replyTo: input.replyTo,
        sourceIds: [...citations],
        level,
      });
      return c.json({ id, body: answer, citations: [...citations] }, 201);
    }),
  );
}

async function saveAnswer(
  prisma: PrismaClient,
  actor: ChatActor,
  chatId: string,
  answer: {
    id: string;
    botId: string;
    name: string;
    answer: string;
    replyTo?: string;
    sourceIds: string[];
    level: ReturnType<typeof maximumDataLevel>;
  },
) {
  const sealed = await chatContent(prisma, actor).seal(
    "koala_pilot_chat_messages",
    answer.id,
    chatId,
    answer.answer,
  );
  await prisma.$transaction(async (tx) => {
    const [visible] =
      (await tx.$queryRaw`SELECT 1 FROM secondfire_pilot_chats WHERE id = ${chatId}::uuid`) as unknown[];
    found(visible);
    await runAsSystemInTransaction(
      tx,
      "write the Koala answer into the checked chat",
      () => tx.$executeRaw`
      INSERT INTO secondfire_pilot_chat_messages (id, chat_id, bot_id, author_name, body, reply_id, level, citations)
      VALUES (${answer.id}::uuid, ${chatId}::uuid, ${answer.botId}, ${answer.name}, ${sealed},
        ${answer.replyTo ?? null}::uuid, ${answer.level}::secondfire_data_level, ${answer.sourceIds}::uuid[])
    `,
    );
  });
}
