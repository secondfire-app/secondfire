import type { Actor } from "@rakazo/contracts";
import { koalaItalianTerms, koalaItalianWords } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { runAsSystem, runAsTenant, searchHistory, searchKoalaPracticeMemory } from "@rakazo/db";
import { querySpaceSearch } from "../content/search.js";
import { MemoryFiles } from "../memory-files.js";
import { measureRefKey } from "./corpus.js";
import type { MeasureAnswer, MeasureHit, MeasureSearch } from "./search.js";
import { MEASURE_RESULTS } from "./search.js";
import type { MeasureSeed } from "./seed.js";

/**
 * Koala fork, misura della memoria: how each store is searched today, with the very functions
 * people and agents use. Nothing is added: what a function returns is what counts.
 *
 * - the sheets of «Memoria»: the field «Cerca nei fogli» (a substring of title, description
 *   and content);
 * - the search of the sidebar: `ILIKE` over the messages (prefixes of words when sealed);
 * - `search_history`, the agents' tool: every word of the question must be in the message;
 * - the practice memory: Italian full text, words in OR, BM25.
 *
 * The agents' notes have no search at all today, for people or for agents: no arm.
 */
const found = (hits: MeasureHit[]): MeasureAnswer => ({
  hits: hits.slice(0, MEASURE_RESULTS),
  // These functions give no score: something came back, or nothing did.
  confidence: hits.length ? 1 : 0,
  modelCalls: 0,
});
const place = (ref: MeasureHit["ref"], position: number): MeasureHit => ({
  key: measureRefKey(ref),
  ref,
  score: 1 / (position + 1),
});

export function measureTodaySheets(seed: MeasureSeed): MeasureSearch {
  const files = new MemoryFiles(seed.sheetsDirectory);
  return async (question) =>
    found(
      (await files.list(question)).sheets.map((sheet, index) =>
        place({ source: `foglio:${sheet.path}`, version: 1, locator: "foglio" }, index),
      ),
    );
}

export function measureTodaySidebar(prisma: PrismaClient, seed: MeasureSeed): MeasureSearch {
  const actor: Actor = {
    userId: seed.askerId,
    spaceId: seed.spaceId,
    email: `${seed.askerId}@example.test`,
    isDeploymentOwner: false,
  };
  return async (question) => {
    const hits = await querySpaceSearch(prisma, actor, question);
    return found(
      hits.flatMap((hit, index) => {
        const ref =
          hit.kind === "message" && hit.messageId
            ? seed.refs.message.get(hit.messageId)
            : undefined;
        return ref ? [place(ref, index)] : [];
      }),
    );
  };
}

export function measureTodayHistory(prisma: PrismaClient, seed: MeasureSeed): MeasureSearch {
  const scope = {
    spaceId: seed.spaceId,
    userId: seed.askerId,
    threadId: seed.askerThreadId,
    botId: seed.askerBotId,
    allowMyChats: true,
  };
  return async (question) => {
    const ids: string[] = [];
    let offset: number | undefined;
    // The tool gives five excerpts a page: an agent that goes on reads the next pages.
    while (ids.length < MEASURE_RESULTS) {
      const page = await runAsSystem("misura: search_history", () =>
        searchHistory(prisma, scope, {
          scope: "my_chats",
          query: question.slice(0, 500),
          limit: 5,
          offset,
        }),
      );
      ids.push(...page.messages.map((message) => message.messageId));
      const next = page.nextSearch as { offset?: number } | null;
      if (!next || next.offset === undefined) break;
      offset = next.offset;
    }
    return found(
      ids.flatMap((id, index) => {
        const ref = seed.refs.message.get(id);
        return ref ? [place(ref, index)] : [];
      }),
    );
  };
}

export function measureTodayPractice(prisma: PrismaClient, seed: MeasureSeed): MeasureSearch {
  const scope = { spaceId: seed.spaceId, userId: seed.askerId };
  return async (question) => {
    const result = await runAsTenant(scope, () =>
      searchKoalaPracticeMemory(prisma, scope, { practiceId: seed.practiceId, query: question }),
    );
    const terms = new Set(koalaItalianTerms(question)).size;
    const hits = result.hits.flatMap((hit) => {
      const ref = seed.refs[hit.kind].get(hit.id);
      return ref ? [{ key: measureRefKey(ref), ref, score: hit.score }] : [];
    });
    return {
      hits: hits.slice(0, MEASURE_RESULTS),
      confidence: hits.length && terms ? hits[0]!.score / terms : 0,
      modelCalls: 0,
    };
  };
}

/**
 * What a person does when the whole question finds nothing: she types one word. Which word is
 * decided by a rule, not by a look at the results: the longest full word of the question, the
 * first one when two are as long.
 */
export function measureOneWord(question: string): string {
  const full = new Set(koalaItalianTerms(question));
  const words = koalaItalianWords(question).filter(
    (word) => word.length > 3 && [...full].some((term) => word.startsWith(term)),
  );
  return words.reduce((best, word) => (word.length > best.length ? word : best), "") || question;
}

/** The same search, asked with the one word of `measureOneWord`. */
export function measureWithOneWord(search: MeasureSearch): MeasureSearch {
  return (question) => search(measureOneWord(question));
}
