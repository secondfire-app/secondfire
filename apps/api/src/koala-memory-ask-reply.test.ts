import type { KoalaMemoryChecked, KoalaMemorySource } from "@rakazo/adapters";
import { describe, expect, it, vi } from "vitest";
import { koalaMemoryAskReply } from "./koala-memory-ask-reply.js";
import type { KoalaMemorySearchSetup } from "./koala-memory-search-deps.js";

/**
 * Koala fork, memoria: «Chiedi alla memoria» gives the places found unless the space turned on
 * the written answer, the person has a model, and the agent and its check both finished.
 */
const source = (key: string): KoalaMemorySource => ({
  key,
  deposit: "chat",
  title: "Trattativa",
  who: "Acquisti",
  when: "2026-11-03T09:00:00.000Z",
  snippet: "…",
  link: { kind: "message", threadId: "t", messageId: key, seq: 1, botId: "b", groupId: null },
  score: 1,
});
const checked = (over: Partial<KoalaMemoryChecked>): KoalaMemoryChecked => ({
  outcome: "risposta",
  answer: "L'ottone costa 7,10.",
  raw: "",
  notFound: false,
  sources: [source("message:a")],
  superseded: [source("message:old")],
  proposed: [source("message:a")],
  opened: [],
  texts: {},
  searches: [],
  mode: "significato",
  requests: 4,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  reasoningTokens: 0,
  ms: 1,
  outOfSteps: false,
  check: {
    verdict: "risponde",
    raw: "ESITO: RISPONDE",
    requests: 1,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    reasoningTokens: 0,
    ms: 1,
  },
  ...over,
});
const actor = { spaceId: "s", userId: "u" };
const model = { provider: "p", id: "m" } as never;

function setup(options: { ask?: boolean; model?: "none" } = {}) {
  const resolveModel = vi.fn(async () => {
    if (options.model === "none") throw new Error("no model connected");
    return model;
  });
  const search: KoalaMemorySearchSetup = {
    deps: { prisma: {} as never },
    ...(options.ask === false ? {} : { ask: { runtime: {} as never, resolveModel } }),
  };
  const list = vi.fn(async () => ({
    sources: [source("message:1"), source("message:2")],
    mode: "significato" as const,
  }));
  return { search, list, resolveModel };
}
const ask = (
  made: ReturnType<typeof setup>,
  on: boolean,
  answer: ReturnType<typeof vi.fn> = vi.fn(async () => checked({})),
) => {
  const enabled = vi.fn(async () => on);
  return {
    enabled,
    answer,
    reply: koalaMemoryAskReply({
      search: made.search,
      actor,
      question: "Quanto costa l'ottone?",
      enabled,
      answer: answer as never,
      list: made.list as never,
    }),
  };
};

describe("«Chiedi alla memoria»: what the person gets", () => {
  it("gives the places found, and asks no model, while the space's switch is off", async () => {
    const made = setup();
    const { reply, answer } = ask(made, false);
    expect(await reply).toMatchObject({ kind: "elenco", answer: null, notFound: false });
    expect((await reply).sources.map((found) => found.key)).toEqual(["message:1", "message:2"]);
    expect(answer).not.toHaveBeenCalled();
    expect(made.resolveModel).not.toHaveBeenCalled();
  });

  it("gives the places found where the installation has no agent that answers", async () => {
    const made = setup({ ask: false });
    const { reply, enabled, answer } = ask(made, true);
    expect((await reply).kind).toBe("elenco");
    expect(enabled).not.toHaveBeenCalled();
    expect(answer).not.toHaveBeenCalled();
  });

  it("gives the places found, with no error, when the person has no model connected", async () => {
    const made = setup({ model: "none" });
    const { reply, answer } = ask(made, true);
    expect((await reply).kind).toBe("elenco");
    expect(answer).not.toHaveBeenCalled();
  });

  it("gives the checked answer with its sources when the switch is on", async () => {
    const { reply } = ask(setup(), true);
    const got = await reply;
    expect(got).toMatchObject({
      kind: "risposta",
      answer: "L'ottone costa 7,10.",
      notFound: false,
    });
    expect(got.sources.map((found) => found.key)).toEqual(["message:a"]);
    expect(got.superseded.map((found) => found.key)).toEqual(["message:old"]);
    // What the page receives carries no score of the search.
    expect(got.sources[0]).not.toHaveProperty("score");
  });

  it("gives a nearby source as «vicina», with no answer", async () => {
    const { reply } = ask(
      setup(),
      true,
      vi.fn(async () => checked({ outcome: "vicina", answer: "", superseded: [] })),
    );
    const got = await reply;
    expect(got).toMatchObject({ kind: "vicina", answer: null, notFound: false, superseded: [] });
    expect(got.sources.map((found) => found.key)).toEqual(["message:a"]);
  });

  it("says «Non ne abbiamo parlato.» with no source when there is nothing", async () => {
    const { reply } = ask(
      setup(),
      true,
      vi.fn(async () => checked({ outcome: "niente", notFound: true, sources: [] })),
    );
    expect(await reply).toMatchObject({
      kind: "risposta",
      answer: "Non ne abbiamo parlato.",
      notFound: true,
      sources: [],
      superseded: [],
    });
  });

  it("falls back to the places found when the agent or the check failed, or ran out of steps", async () => {
    const failed = ask(
      setup(),
      true,
      vi.fn(async () => checked({ outcome: "niente", sources: [], error: "Tempo scaduto" })),
    );
    expect((await failed.reply).kind).toBe("elenco");
    const steps = ask(
      setup(),
      true,
      vi.fn(async () =>
        checked({ outcome: "niente", sources: [], outOfSteps: true, check: undefined }),
      ),
    );
    expect((await steps.reply).kind).toBe("elenco");
  });
});
