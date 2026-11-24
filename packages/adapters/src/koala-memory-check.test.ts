import type { AgentRuntime, AgentRuntimeEvent } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { KOALA_MEMORY_ASK_STEPS, KOALA_MEMORY_NOT_FOUND } from "./koala-memory-ask.js";
import {
  KOALA_MEMORY_CHECK_PURPOSE,
  KOALA_MEMORY_CHECK_SOURCE_CHARS,
  koalaAnswerMemory,
  koalaMemoryCheckInstructions,
  koalaMemoryCheckPrompt,
  koalaMemoryReadCheck,
} from "./koala-memory-check.js";

const search = vi.hoisted(() => ({
  koalaSearchMemory: vi.fn(),
  koalaOpenMemorySource: vi.fn(),
}));
vi.mock("./koala-memory-search.js", () => search);

const source = (key: string, title = "Contratto quadro delle barre") => ({
  key,
  deposit: "pratica" as const,
  title,
  who: "Acquisti",
  when: "2026-10-02T08:00:00.000Z",
  snippet: "…",
  link: { kind: "practice" as const, practiceId: "p" },
  score: 1,
});

type Run = {
  tools: unknown[];
  instructions: string;
  prompt: string;
  gatewayPurpose?: string;
  executeTool?: (name: string, args: Record<string, unknown>) => Promise<unknown>;
};

/**
 * A runtime with two scripts: the agent's (tool calls, then its last message) and the check's
 * (one message, or what `check` does). It keeps every request it was asked.
 */
function scripted(
  calls: Array<[name: string, args: Record<string, unknown>]>,
  last: string,
  check: string | ((run: Run) => AsyncIterable<AgentRuntimeEvent>),
) {
  const asked: Run[] = [];
  const runtime = {
    describe: () => ({}) as never,
    abort: vi.fn(async () => {}),
    async *run(request: Run): AsyncIterable<AgentRuntimeEvent> {
      asked.push(request);
      if (!request.tools.length) {
        if (typeof check !== "string") return yield* check(request);
        yield { type: "usage", inputTokens: 300, outputTokens: 40 } as AgentRuntimeEvent;
        yield { type: "text", text: check } as AgentRuntimeEvent;
        return;
      }
      for (const [name, args] of calls) {
        yield { type: "usage", inputTokens: 100, outputTokens: 10 } as AgentRuntimeEvent;
        await request.executeTool!(name, args);
      }
      yield { type: "usage", inputTokens: 100, outputTokens: 10 } as AgentRuntimeEvent;
      yield { type: "text", text: last } as AgentRuntimeEvent;
    },
  } as unknown as AgentRuntime;
  return { runtime, asked };
}
const actor = { spaceId: "s", userId: "u" };
const deps = (runtime: AgentRuntime) => ({ prisma: {} as never, runtime, model: {} as never });
const PENALTY = "Penale per ritardo: 0,5% del valore della consegna per ogni settimana.";
const opens = (key: string, text = PENALTY) =>
  search.koalaOpenMemorySource.mockResolvedValue({ ...source(key), text });
const QUESTION = "Che penale paga Valtorta quando ci consegna in ritardo?";
const PROPOSED = "Valtorta paga lo 0,5% a settimana.\nFONTI: passage:1";
const oneOpen: Array<[string, Record<string, unknown>]> = [["apri_fonte", { fonte: "passage:1" }]];

describe("«Chiedi alla memoria»: how the check's verdict is read", () => {
  it("reads the three verdicts, also when the model dresses the line", () => {
    expect(koalaMemoryReadCheck("COSE:\n- Valtorta: torna (…)\nESITO: RISPONDE")).toBe("risponde");
    expect(koalaMemoryReadCheck("**ESITO:** VICINA")).toBe("vicina");
    expect(koalaMemoryReadCheck("- ESITO: niente")).toBe("niente");
  });

  it("gives no verdict when the model wrote none: then no answer is shown", () => {
    expect(koalaMemoryReadCheck("Mi sembra giusta.")).toBeNull();
    expect(koalaMemoryReadCheck("ESITO: FORSE")).toBeNull();
    expect(koalaMemoryReadCheck("")).toBeNull();
  });

  it("does not let «risponde» through when one thing of the question does not match", () => {
    expect(
      koalaMemoryReadCheck(
        "COSE:\n- Valtorta: non torna (il contratto è di Metalli Brennero)\n- penale: torna\nESITO: RISPONDE",
      ),
    ).toBe("vicina");
  });
});

describe("«Chiedi alla memoria»: what the check receives", () => {
  it("gets the question, the proposed answer and the text of the sources, and nothing else", () => {
    const prompt = koalaMemoryCheckPrompt(QUESTION, "Valtorta paga lo 0,5%.", [
      {
        title: "Contratto quadro",
        deposit: "pratica",
        who: "Acquisti",
        when: "2026-10-02T08:00:00.000Z",
        text: PENALTY,
      },
    ]);
    expect(prompt).toContain(QUESTION);
    expect(prompt).toContain("Valtorta paga lo 0,5%.");
    expect(prompt).toContain(PENALTY);
    expect(prompt).toContain("FONTE 1 · pratica · Contratto quadro · Acquisti · 2026-10-02");
    expect(prompt).not.toContain("passage:");
  });

  it("cuts a long source and says so", () => {
    const prompt = koalaMemoryCheckPrompt("d", "r", [
      {
        title: "Foglio",
        deposit: "foglio",
        who: null,
        when: null,
        text: "a".repeat(KOALA_MEMORY_CHECK_SOURCE_CHARS + 50),
      },
    ]);
    expect(prompt).toContain("[testo tagliato]");
    expect(prompt.length).toBeLessThan(KOALA_MEMORY_CHECK_SOURCE_CHARS + 200);
  });

  it("is told that another supplier, zone or year does not match, and not to guess", () => {
    const text = koalaMemoryCheckInstructions();
    expect(text).toContain("un altro fornitore");
    expect(text).toContain("un'altra zona");
    expect(text).toContain("un altro anno");
    expect(text).toContain("non indovinare");
    expect(text).toContain("ESITO: RISPONDE | VICINA | NIENTE");
  });
});

describe("«Chiedi alla memoria»: the agent proposes, the check decides", () => {
  it("shows the answer only when the check says the sources speak of exactly that", async () => {
    opens("passage:1");
    const { runtime, asked } = scripted(
      oneOpen,
      PROPOSED,
      "COSE:\n- Valtorta: torna (contratto con Valtorta)\nESITO: RISPONDE",
    );
    const reply = await koalaAnswerMemory(deps(runtime), actor, QUESTION);
    expect(reply).toMatchObject({
      outcome: "risposta",
      answer: "Valtorta paga lo 0,5% a settimana.",
      notFound: false,
      requests: 3,
      inputTokens: 500,
    });
    expect(reply.sources.map((found) => found.key)).toEqual(["passage:1"]);
    expect(reply.check?.verdict).toBe("risponde");
    // The check is a request of its own: no tool, its own instructions and purpose, and of the
    // agent's work only the answer and the text it read.
    const check = asked[1]!;
    expect(check.tools).toEqual([]);
    expect(check.gatewayPurpose).toBe(KOALA_MEMORY_CHECK_PURPOSE);
    expect(check.instructions).toBe(koalaMemoryCheckInstructions());
    expect(check.prompt).toContain(PENALTY);
    expect(check.prompt).not.toContain("FONTI: passage:1");
  });

  it("gives a nearby fact as «una cosa vicina», never as the answer", async () => {
    opens("passage:1");
    const { runtime } = scripted(
      oneOpen,
      PROPOSED,
      "COSE:\n- Valtorta: non torna (il contratto è di Metalli Brennero)\nESITO: VICINA",
    );
    const reply = await koalaAnswerMemory(deps(runtime), actor, QUESTION);
    expect(reply).toMatchObject({ outcome: "vicina", answer: "", notFound: false, superseded: [] });
    expect(reply.sources.map((found) => found.key)).toEqual(["passage:1"]);
    expect(reply.proposed.map((found) => found.key)).toEqual(["passage:1"]);
  });

  it("says «Non ne abbiamo parlato.» and names no source when the sources are about something else", async () => {
    opens("passage:1");
    const { runtime } = scripted(oneOpen, PROPOSED, "ESITO: NIENTE");
    const reply = await koalaAnswerMemory(deps(runtime), actor, QUESTION);
    expect(reply).toMatchObject({
      outcome: "niente",
      answer: KOALA_MEMORY_NOT_FOUND,
      notFound: true,
      sources: [],
    });
    expect(reply.error).toBeUndefined();
    expect(reply.proposed.map((found) => found.key)).toEqual(["passage:1"]);
  });

  it("does not ask the check when the agent found nothing: no request more", async () => {
    const { runtime, asked } = scripted([], `${KOALA_MEMORY_NOT_FOUND}\nFONTI: nessuna`, "x");
    const reply = await koalaAnswerMemory(deps(runtime), actor, QUESTION);
    expect(reply).toMatchObject({ outcome: "niente", notFound: true, requests: 1 });
    expect(reply.check).toBeUndefined();
    expect(asked).toHaveLength(1);
  });

  it("shows no answer when the check writes no verdict, fails or asks for a tool", async () => {
    opens("passage:1");
    const unclear = scripted(oneOpen, PROPOSED, "Direi di sì.");
    const first = await koalaAnswerMemory(deps(unclear.runtime), actor, QUESTION);
    expect(first).toMatchObject({ outcome: "niente", sources: [] });
    expect(first.error).toContain("non ha scritto un esito");

    const broken = scripted(oneOpen, PROPOSED, () => {
      throw new Error("modello non raggiungibile");
    });
    const second = await koalaAnswerMemory(deps(broken.runtime), actor, QUESTION);
    expect(second).toMatchObject({
      outcome: "niente",
      sources: [],
      error: "modello non raggiungibile",
    });

    const tool = scripted(oneOpen, PROPOSED, async function* (run) {
      yield { type: "usage", inputTokens: 1, outputTokens: 1 } as AgentRuntimeEvent;
      await run.executeTool!("cerca_memoria", { domanda: "x" });
      yield { type: "text", text: "ESITO: RISPONDE" } as AgentRuntimeEvent;
    });
    const third = await koalaAnswerMemory(deps(tool.runtime), actor, QUESTION);
    expect(third.outcome).toBe("niente");
    expect(search.koalaSearchMemory).not.toHaveBeenCalled();
  });

  it("never asks the model more than nine times: eight for the agent, one for the check", async () => {
    search.koalaSearchMemory.mockResolvedValue({ sources: [], mode: "significato" });
    opens("passage:1");
    // Six searches and the opening use the seven tools; an eighth use would stop the question.
    const seven: Array<[string, Record<string, unknown>]> = [
      ...Array.from(
        { length: KOALA_MEMORY_ASK_STEPS - 2 },
        (_, index): [string, Record<string, unknown>] => [
          "cerca_memoria",
          { domanda: `prova ${index}` },
        ],
      ),
      ...oneOpen,
    ];
    const { runtime } = scripted(seven, PROPOSED, "ESITO: RISPONDE");
    const reply = await koalaAnswerMemory(deps(runtime), actor, QUESTION);
    expect(reply.outcome).toBe("risposta");
    expect(reply.requests).toBe(KOALA_MEMORY_ASK_STEPS + 1);

    const eight = scripted(
      [...seven, ["cerca_memoria", { domanda: "ancora" }]],
      PROPOSED,
      "ESITO: RISPONDE",
    );
    const stopped = await koalaAnswerMemory(deps(eight.runtime), actor, QUESTION);
    expect(stopped).toMatchObject({ outcome: "niente", outOfSteps: true });
    expect(stopped.requests).toBeLessThanOrEqual(KOALA_MEMORY_ASK_STEPS);
    expect(stopped.check).toBeUndefined();
  });

  it("checks the text the agent read, also for a neighbour it cites", async () => {
    search.koalaOpenMemorySource.mockResolvedValue({
      ...source("message:1"),
      text: "Com'è finita con le barre?",
      before: [],
      after: [{ source: source("message:2"), text: "Chiuso a 7,10 dal 3 novembre.", whole: true }],
      moreAfter: 0,
    });
    const { runtime, asked } = scripted(
      [["apri_fonte", { fonte: "message:1" }]],
      "Chiuso a 7,10.\nFONTI: message:2",
      "ESITO: RISPONDE",
    );
    const reply = await koalaAnswerMemory(deps(runtime), actor, "Com'è finita con le barre?");
    expect(reply.outcome).toBe("risposta");
    expect(asked[1]!.prompt).toContain("Chiuso a 7,10 dal 3 novembre.");
  });
});
