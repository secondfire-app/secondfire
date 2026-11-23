import type { KoalaMemoryActor, KoalaMemorySource } from "@rakazo/adapters";
import {
  KOALA_MEMORY_ASK_SOURCES,
  KOALA_MEMORY_NOT_FOUND,
  koalaAnswerMemory,
  koalaSearchMemory,
} from "@rakazo/adapters";
import type { KoalaMemoryAnswerView, KoalaMemorySourceView } from "@rakazo/contracts";
import { getLogger } from "@rakazo/logging";
import type { KoalaMemorySearchSetup } from "./koala-memory-search-deps.js";

/**
 * Koala fork, memoria: what a person gets from «Chiedi alla memoria» (23/11/2026).
 *
 * Always the places found, unless every one of these holds: the installation has the agent
 * that answers, the space turned on the written answer (experimental, off by default), the
 * person has a model connected, and the agent and its check both finished. Then: the answer
 * with its sources when the check says they speak of exactly the thing asked; the sources as
 * «a thing close» when it says they do not; «Non ne abbiamo parlato.» when there is nothing.
 * Anything that fails gives the list, never an error.
 */
export const koalaMemorySourceView = ({
  score: _score,
  later: _later,
  ...source
}: KoalaMemorySource): KoalaMemorySourceView => source;

export async function koalaMemoryAskReply(input: {
  search: KoalaMemorySearchSetup;
  actor: KoalaMemoryActor;
  question: string;
  /** Whether the space turned on the written answer. Asked only where the agent exists. */
  enabled: () => Promise<boolean>;
  today?: string;
  signal?: AbortSignal;
  answer?: typeof koalaAnswerMemory;
  list?: typeof koalaSearchMemory;
}): Promise<KoalaMemoryAnswerView> {
  const { deps, ask } = input.search;
  const { actor } = input;
  const on = ask ? await input.enabled() : false;
  // The person's own model, as in their chats.
  const model =
    ask && on
      ? await ask
          .resolveModel({ userId: actor.userId, spaceId: actor.spaceId })
          .catch((error: unknown) => {
            getLogger().info("chiedi alla memoria: no model for this person, list only", { error });
            return null;
          })
      : null;
  if (ask && model) {
    const reply = await (input.answer ?? koalaAnswerMemory)(
      { ...deps, runtime: ask.runtime, model },
      actor,
      input.question,
      { today: input.today ?? new Date().toISOString().slice(0, 10), signal: input.signal },
    );
    // Stopped for the steps before it could answer: it did not look to the end, so it cannot
    // say «Non ne abbiamo parlato.»
    const unfinished = reply.outOfSteps && !reply.check;
    if (!reply.error && !unfinished) {
      if (reply.outcome === "vicina")
        return {
          kind: "vicina",
          answer: null,
          notFound: false,
          sources: reply.sources.map(koalaMemorySourceView),
          superseded: [],
          mode: reply.mode,
        };
      const nothing = reply.outcome === "niente";
      return {
        kind: "risposta",
        answer: nothing ? KOALA_MEMORY_NOT_FOUND : reply.answer,
        notFound: nothing,
        sources: nothing ? [] : reply.sources.map(koalaMemorySourceView),
        superseded: nothing ? [] : reply.superseded.map(koalaMemorySourceView),
        mode: reply.mode,
      };
    }
    getLogger().warn("chiedi alla memoria: no checked answer, list instead", {
      error: reply.error ?? "passi finiti",
    });
  }
  const list = await (input.list ?? koalaSearchMemory)(deps, actor, {
    query: input.question,
    limit: KOALA_MEMORY_ASK_SOURCES,
  });
  return {
    kind: "elenco",
    answer: null,
    notFound: false,
    sources: list.sources.map(koalaMemorySourceView),
    superseded: [],
    mode: list.mode,
  };
}
