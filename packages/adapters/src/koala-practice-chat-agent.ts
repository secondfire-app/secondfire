import { randomUUID } from "node:crypto";
import type { AgentRunRequest, AgentRuntime } from "@rakazo/adapter-kit";
import { isModelCredentialRejected } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { runAsTenant } from "@rakazo/db";
import type { KoalaModelGateway } from "./koala-model-gateway.js";
import type { KoalaPracticeModel } from "./koala-practice-agent.js";
import { koalaAnswerFromEvidence, koalaPracticeEvidence } from "./koala-practice-retrieval.js";

/**
 * Koala fork, chat di pratica (20/11/2026), blocco B: the practice's agent answering in the
 * dedicated chat. Its whole context is that one practice:
 * - memory: only the practice's search chain (facts, sources and their passages, episodes),
 *   read with the asker's identity narrowed to the practice; the space's memory stays out, as in
 *   the chain of memoria fase 3;
 * - only what every person of the chat may read: nothing an agent produced (scelta A of 19/11);
 * - no tools at all: no email, calendar, other chats, personal memory or company computer. A
 *   tool that cannot keep to the practice is not offered, and none can.
 * Every model call passes Koala Gateway with the purpose «chat di pratica».
 */
export const KOALA_PRACTICE_CHAT_PURPOSE = "chat di pratica";
export const KOALA_PRACTICE_CHAT_BOT = "koala-practice-chat";
const FAILED = /^(?:I hit a problem:|Unknown model )/i;

export class PracticeCompanyModelRevokedError extends Error {
  constructor(readonly usedBeforeRevocation = false) {
    super("Il collegamento aziendale per le pratiche è stato revocato.");
  }
}

export type KoalaPracticeChatActor = { spaceId: string; userId: string; botId?: string };

/**
 * The model designated by the client company, run by a runtime with no tools, no history and no
 * instructions beyond the chain's. `model` is already resolved for whoever pays.
 */
export function koalaRuntimePracticeModel(
  runtime: AgentRuntime,
  model: AgentRunRequest["model"],
  actor: KoalaPracticeChatActor,
): KoalaPracticeModel {
  return {
    provider: model.provider,
    model: model.id,
    method: model.oauth ? "oauth" : "api-key",
    endpoint: model.baseUrl,
    async complete(prompt, options) {
      const id = `${KOALA_PRACTICE_CHAT_BOT}:${randomUUID()}`;
      const controller = new AbortController();
      let streamed = "";
      let final = "";
      try {
        for await (const event of runtime.run(
          {
            botId: KOALA_PRACTICE_CHAT_BOT,
            threadId: id,
            runId: id,
            gatewayPurpose: KOALA_PRACTICE_CHAT_PURPOSE,
            // The highest level of what the chain sends, as the chain's own call carries it.
            ...(options?.dataLevel ? { gatewayDataLevel: options.dataLevel } : {}),
            usageOperationKind: "setup",
            prompt: prompt.user,
            instructions: prompt.system,
            history: [],
            tools: [],
            model: { ...model, thinkingLevel: "off" },
            allowSilentEmpty: true,
          },
          {
            operationId: id,
            traceId: id,
            spaceId: actor.spaceId,
            userId: actor.userId,
            signal: controller.signal,
          },
        )) {
          if (event.type === "text") streamed += event.text;
          else if (event.type === "done" && event.text) final = event.text;
        }
      } finally {
        await runtime.abort(id).catch(() => undefined);
      }
      const text = (final || streamed).trim();
      if (FAILED.test(text) && isModelCredentialRejected(new Error(text)))
        throw new PracticeCompanyModelRevokedError();
      if (!text || FAILED.test(text)) throw new Error("Il modello non ha risposto");
      return text;
    },
  };
}

export type KoalaPracticeChatAnswer = { text: string; citations: string[] };

/**
 * The agent's answer to a question asked in the chat of `practiceId`. The search runs as the
 * asker narrowed to that practice (`workPractices`), so the database never hands it a row of
 * another practice or of the space's memory, whatever the asker could see elsewhere.
 */
export async function koalaPracticeChatAnswer(
  deps: {
    prisma: Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
    gateway: KoalaModelGateway;
    model: KoalaPracticeModel;
  },
  actor: KoalaPracticeChatActor,
  input: { practiceId: string; question: string },
): Promise<KoalaPracticeChatAnswer> {
  const retrieval = {
    prisma: deps.prisma,
    gateway: deps.gateway,
    model: deps.model,
    purpose: KOALA_PRACTICE_CHAT_PURPOSE,
  };
  return runAsTenant(
    { spaceId: actor.spaceId, userId: actor.userId, workPractices: [input.practiceId] },
    async () => {
      const pack = await koalaPracticeEvidence(retrieval, actor, {
        practiceId: input.practiceId,
        question: input.question,
        reread: true,
        withoutAgentWork: true,
      });
      const answer = await koalaAnswerFromEvidence(retrieval, actor, pack);
      return {
        text: answer.answer,
        citations: answer.citations.map((citation) => citation.passageId),
      };
    },
  );
}
