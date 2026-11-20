import type { KoalaPracticeModel } from "@rakazo/adapters";

/**
 * Koala fork, chat di pratica: who writes in the chat of a practice, for the model that answers
 * them. `spaceId` is the company's space; `consultant` says the writer is the invited consultant.
 */
export type KoalaPracticeChatWriter = {
  userId: string;
  spaceId: string;
  consultant: boolean;
  /** The practice's agent the answer speaks for. */
  botId: string;
};

/** The writer's model from their own connections, or null when they have none to use. */
export type KoalaPracticeChatModelResolver = (
  writer: KoalaPracticeChatWriter,
) => Promise<KoalaPracticeModel | null>;
