import {
  KoalaLevelDeniedError,
  koalaGateway,
  koalaLevelDenialChatText,
  koalaPracticeChatAnswer,
  PracticeCompanyModelRevokedError,
} from "@rakazo/adapters";
import type { KoalaPracticeAgentStatus } from "@rakazo/contracts";
import type { KoalaPracticeMessageView, PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  addKoalaPracticeAgentAnswer,
  koalaPracticeChatAgentCard,
  koalaPracticeChatAgentId,
  runAsSystem,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { KoalaPracticeChatModelResolver } from "./koala-practice-chat-model.js";

/**
 * The client company's designated model answers. Access and evidence are scoped to this
 * practice. Every model call passes Koala Gateway. No other payer is tried on failure.
 */
export type KoalaPracticeAskOutcome = {
  reply: KoalaPracticeMessageView | null;
  agent: { status: KoalaPracticeAgentStatus; detail: string | null };
};

export const KOALA_PRACTICE_NO_MODEL = {
  consultant:
    "La domanda si è fermata senza addebiti. Il modello scelto dall’azienda per le pratiche manca o non è disponibile. Il titolare riceve un avviso.",
  company:
    "La domanda si è fermata senza addebiti. Il titolare o un amministratore deve scegliere un modello aziendale disponibile per le pratiche.",
} as const;

export async function askKoalaPracticeAgent(
  deps: {
    prisma: PrismaClient;
    practiceChatModel?: KoalaPracticeChatModelResolver;
    events?: ThreadEvents;
  },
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
    ? await deps.practiceChatModel({ ...scope, botId, practiceId }).catch((error: unknown) => {
        getLogger().warn("practice chat: the designated company model is unavailable", { error });
        return null;
      })
    : null;
  const unavailable = async (usedBeforeRevocation = false): Promise<KoalaPracticeAskOutcome> => {
    const notified = await runAsSystem(
      "notify the company owner of an unanswered practice question",
      () =>
        deps.prisma.organization.updateManyAndReturn({
          where: { practiceModelNoticeAt: null, spaces: { some: { id: scope.spaceId } } },
          data: { practiceModelNoticeAt: new Date() },
          select: { id: true },
        }),
    );
    if (notified[0]) await deps.events?.publishOrganizationChange?.(notified[0].id);
    return {
      reply: null,
      agent: {
        status: "no_model",
        detail: usedBeforeRevocation
          ? "Il modello aziendale è stato revocato durante la risposta. La pratica si è fermata e il titolare riceve un avviso."
          : scope.consultant
            ? KOALA_PRACTICE_NO_MODEL.consultant
            : KOALA_PRACTICE_NO_MODEL.company,
      },
    };
  };
  if (!model) return unavailable();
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
    if (error instanceof PracticeCompanyModelRevokedError)
      return unavailable(error.usedBeforeRevocation);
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
