import {
  KoalaLevelDeniedError,
  koalaGateway,
  koalaLevelDenialChatText,
  koalaPracticeChatAnswer,
} from "@rakazo/adapters";
import type { KoalaPracticeAgentStatus } from "@rakazo/contracts";
import type { KoalaPracticeMessageView, PrismaClient } from "@rakazo/db";
import {
  addKoalaPracticeAgentAnswer,
  koalaPracticeChatAgentCard,
  koalaPracticeChatAgentId,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { KoalaPracticeChatModelResolver } from "./koala-practice-chat-model.js";

/**
 * Koala fork, chat di pratica, blocchi B e C: a question to the practice's agent. The writer's
 * own model answers (for a consultant, only a connection of their own account: never the
 * company's credentials, credits or connections, and no fallback). The agent reads only the
 * practice (koalaPracticeChatAnswer) and every call passes Koala Gateway.
 */
export type KoalaPracticeAskOutcome = {
  reply: KoalaPracticeMessageView | null;
  agent: { status: KoalaPracticeAgentStatus; detail: string | null };
};

export const KOALA_PRACTICE_NO_MODEL = {
  consultant:
    "Per far rispondere l'agente serve un modello collegato al tuo account. Collegalo dalla chat: «Collega il tuo modello». L'azienda non paga le tue domande.",
  company:
    "Per far rispondere l'agente serve un modello collegato al tuo account. Collegalo in Impostazioni, Modelli.",
} as const;

export async function askKoalaPracticeAgent(
  deps: { prisma: PrismaClient; practiceChatModel?: KoalaPracticeChatModelResolver },
  scope: { spaceId: string; userId: string; consultant: boolean },
  practiceId: string,
  question: KoalaPracticeMessageView,
): Promise<KoalaPracticeAskOutcome> {
  const botId = await koalaPracticeChatAgentId(deps.prisma, practiceId);
  const card = botId ? await koalaPracticeChatAgentCard(deps.prisma, practiceId) : null;
  if (!botId || !card)
    return {
      reply: null,
      agent: { status: "no_agent", detail: "Nessun agente partecipa a questa chat." },
    };
  const model = deps.practiceChatModel
    ? await deps.practiceChatModel({ ...scope, botId }).catch((error: unknown) => {
        getLogger().warn("practice chat: the writer's model is not available", { error });
        return null;
      })
    : null;
  if (!model)
    return {
      reply: null,
      agent: {
        status: "no_model",
        detail: scope.consultant
          ? KOALA_PRACTICE_NO_MODEL.consultant
          : KOALA_PRACTICE_NO_MODEL.company,
      },
    };
  try {
    const answer = await koalaPracticeChatAnswer(
      { prisma: deps.prisma, gateway: koalaGateway(deps.prisma), model },
      { spaceId: scope.spaceId, userId: scope.userId, botId },
      { practiceId, question: question.text },
    );
    return {
      reply: await addKoalaPracticeAgentAnswer(deps.prisma, scope, {
        practiceId,
        replyToId: question.id,
        agentName: card.name,
        text: answer.text,
        citations: answer.citations,
      }),
      agent: { status: "answered", detail: null },
    };
  } catch (error) {
    getLogger().warn("practice chat: the agent could not answer", { error });
    // Livelli: a refusal for the level says so, as in every chat; nothing left, no backup.
    const level =
      error instanceof KoalaLevelDeniedError ? koalaLevelDenialChatText(error.message) : undefined;
    return {
      reply: null,
      agent: {
        status: "failed",
        detail: level ?? "L'agente non è riuscito a rispondere. Riprova.",
      },
    };
  }
}
