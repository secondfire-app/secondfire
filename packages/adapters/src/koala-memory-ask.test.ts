import type { AgentRuntime, AgentRuntimeEvent } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  KOALA_MEMORY_ASK_STEPS,
  KOALA_MEMORY_NOT_FOUND,
  koalaAskMemory,
  koalaMemoryAskInstructions,
  koalaMemoryReadAnswer,
  koalaMemoryTools,
} from "./koala-memory-ask.js";

const search = vi.hoisted(() => ({
  koalaSearchMemory: vi.fn(),
  koalaOpenMemorySource: vi.fn(),
}));
vi.mock("./koala-memory-search.js", () => search);

const source = (key: string, when: string) => ({
  key,
  deposit: "chat" as const,
  title: "Trattativa",
  who: "Acquisti",
  when,
  snippet: "…",
  link: {
    kind: "message" as const,
    threadId: "t",
    messageId: key,
    seq: 1,
    botId: "b",
    groupId: null,
  },
  score: 1,
});

/** A runtime that follows a script of tool calls and then says its last message. */
function scripted(calls: Array<[name: string, args: Record<string, unknown>]>, last: string) {
  const results: unknown[] = [];
  const runtime = {
    describe: () => ({}) as never,
    abort: vi.fn(async () => {}),
    async *run(request: {
      executeTool?: (name: string, args: Record<string, unknown>) => Promise<unknown>;
    }): AsyncIterable<AgentRuntimeEvent> {
      for (const [name, args] of calls) {
        yield { type: "usage", inputTokens: 100, outputTokens: 10 } as AgentRuntimeEvent;
        results.push(await request.executeTool!(name, args));
      }
      yield { type: "usage", inputTokens: 100, outputTokens: 10 } as AgentRuntimeEvent;
      yield { type: "text", text: last } as AgentRuntimeEvent;
    },
  } as unknown as AgentRuntime;
  return { runtime, results };
}
const actor = { spaceId: "s", userId: "u" };
const deps = (runtime: AgentRuntime) => ({ prisma: {} as never, runtime, model: {} as never });

describe("«Chiedi alla memoria»: how an answer is read", () => {
  it("keeps the sources the answer names, in order, and drops the lines of the keys", () => {
    const read = koalaMemoryReadAnswer(
      "L'ottone costa 7,10 al chilo dal 3 novembre.\nFONTI: message:b; message:a\nSUPERATE: message:c",
      ["message:a", "message:b", "message:c", "message:d"],
    );
    expect(read.body).toBe("L'ottone costa 7,10 al chilo dal 3 novembre.");
    expect(read.sources).toEqual(["message:b", "message:a"]);
    expect(read.superseded).toEqual(["message:c"]);
  });

  it("reads the line of the sources also when the model dresses it", () => {
    for (const line of ["**FONTI:** message:a", "- FONTI: message:a", "**FONTI**: message:a"]) {
      const read = koalaMemoryReadAnswer(`Costa 7,10.\n${line}`, ["message:a"]);
      expect(read.body, line).toBe("Costa 7,10.");
      expect(read.sources, line).toEqual(["message:a"]);
    }
  });

  it("counts no source that was not opened, and none for «FONTI: nessuna»", () => {
    expect(koalaMemoryReadAnswer("Costa 9.\nFONTI: message:x", ["message:a"]).sources).toEqual([]);
    expect(
      koalaMemoryReadAnswer(`${KOALA_MEMORY_NOT_FOUND}\nFONTI: nessuna`, ["message:a"]),
    ).toEqual({
      body: KOALA_MEMORY_NOT_FOUND,
      sources: [],
      superseded: [],
    });
  });

  it("never lists a replaced source among the sources that prove the answer", () => {
    const read = koalaMemoryReadAnswer(
      "Prima era 7,35 (message:old).\nFONTI: message:new\nSUPERATE: message:old",
      ["message:old", "message:new"],
    );
    expect(read.sources).toEqual(["message:new"]);
    expect(read.superseded).toEqual(["message:old"]);
  });
});

describe("«Chiedi alla memoria»: the agent that searches", () => {
  it("answers only with sources it opened, at most five, and counts the model's requests", async () => {
    search.koalaSearchMemory.mockResolvedValue({
      sources: [source("message:a", "2026-11-19T09:00:00.000Z")],
      mode: "significato",
    });
    search.koalaOpenMemorySource.mockImplementation(async (_deps, _actor, key: string) =>
      key === "message:a"
        ? { ...source(key, "2026-11-19T09:00:00.000Z"), text: "Ottone 7,10." }
        : null,
    );
    const { runtime, results } = scripted(
      [
        ["cerca_memoria", { domanda: "materie prime" }],
        ["apri_fonte", { fonte: "message:a" }],
        ["apri_fonte", { fonte: "message:mai-vista" }],
      ],
      "Sì: l'ottone costa 7,10.\nFONTI: message:a; message:mai-vista",
    );
    const reply = await koalaAskMemory(
      deps(runtime),
      actor,
      "Sappiamo quanto ci costano le materie prime?",
    );
    expect(reply.answer).toBe("Sì: l'ottone costa 7,10.");
    expect(reply.notFound).toBe(false);
    expect(reply.sources.map((found) => found.key)).toEqual(["message:a"]);
    expect(reply.requests).toBe(4);
    expect(reply.searches).toEqual(["materie prime"]);
    expect(results[2]).toEqual({ errore: expect.stringContaining("Fonte sconosciuta") });
    expect(runtime.abort).toHaveBeenCalled();
  });

  it("says «Non ne abbiamo parlato.» when the answer names no opened source", async () => {
    search.koalaSearchMemory.mockResolvedValue({ sources: [], mode: "parole" });
    const { runtime } = scripted(
      [["cerca_memoria", { domanda: "bronzo" }]],
      "Il bronzo costa 9 euro.\nFONTI: nessuna",
    );
    const reply = await koalaAskMemory(deps(runtime), actor, "Qual è il prezzo del bronzo?");
    expect(reply).toMatchObject({
      answer: KOALA_MEMORY_NOT_FOUND,
      notFound: true,
      sources: [],
      mode: "parole",
    });
  });

  it("stops at seven uses of a tool: the eighth step must be the answer", async () => {
    search.koalaSearchMemory.mockResolvedValue({ sources: [], mode: "significato" });
    const many = Array.from({ length: 9 }, (_, index): [string, Record<string, unknown>] => [
      "cerca_memoria",
      { domanda: `prova ${index}` },
    ]);
    const { runtime, results } = scripted(many, "FONTI: nessuna");
    const reply = await koalaAskMemory(deps(runtime), actor, "domanda");
    expect(reply.outOfSteps).toBe(true);
    expect(reply.searches).toHaveLength(KOALA_MEMORY_ASK_STEPS - 1);
    expect(results.at(-1)).toEqual({ errore: expect.stringContaining("Passi finiti") });
  });

  it("counts a neighbour it read whole as a source, and not one that was cut", async () => {
    search.koalaSearchMemory.mockResolvedValue({
      sources: [source("message:a", "2026-11-02T09:00:00.000Z")],
      mode: "significato",
    });
    search.koalaOpenMemorySource.mockResolvedValue({
      ...source("message:a", "2026-11-02T09:00:00.000Z"),
      text: "Mi risulta una fattura di Carraro scaduta.",
      before: [],
      after: [
        {
          source: source("message:fine", "2026-11-16T09:00:00.000Z"),
          text: "Bene. Il blocco delle consegne resta fino al saldo.",
          whole: true,
        },
        {
          source: source("message:lungo", "2026-11-16T09:05:00.000Z"),
          text: "Un messaggio lungo…",
          whole: false,
        },
      ],
      moreAfter: 0,
    });
    const { runtime, results } = scripted(
      [
        ["cerca_memoria", { domanda: "blocco consegne Carraro" }],
        ["apri_fonte", { fonte: "message:a" }],
      ],
      "No: il blocco resta fino al saldo.\n**FONTI:** message:fine; message:lungo",
    );
    const reply = await koalaAskMemory(deps(runtime), actor, "Il blocco a Carraro è stato tolto?");
    expect(reply.sources.map((found) => found.key)).toEqual(["message:fine"]);
    expect(reply.answer).toBe("No: il blocco resta fino al saldo.");
    expect(results[1]).toMatchObject({
      messaggi_dopo: [
        { fonte: "message:fine", testo: expect.stringContaining("fino al saldo") },
        { fonte: "message:lungo", tagliato: true },
      ],
    });
  });

  it("stops a question that does not finish, so the person gets the list instead", async () => {
    const runtime = {
      describe: () => ({}) as never,
      abort: vi.fn(async () => {}),
      async *run(
        _request: unknown,
        context?: { signal?: AbortSignal },
      ): AsyncIterable<AgentRuntimeEvent> {
        await new Promise<void>((resolve) =>
          context?.signal?.addEventListener("abort", () => resolve()),
        );
        yield { type: "text", text: "troppo tardi" } as AgentRuntimeEvent;
      },
    } as unknown as AgentRuntime;
    const reply = await koalaAskMemory(deps(runtime), actor, "domanda", { timeoutMs: 20 });
    expect(reply.error).toMatch(/Tempo scaduto/);
    expect(reply.notFound).toBe(true);
  });

  it("tells the agent to read a chat to its end and to name a replaced source, only in the product mode", () => {
    const after = koalaMemoryAskInstructions("dopo", "2026-11-23");
    expect(after).toContain("Leggi il seguito fino in fondo");
    expect(after).toContain("anche quando è uno dei vicini");
    expect(after).toContain("SUPERATE:");
    expect(after).toContain("Oggi è il 2026-11-23");
    const before = koalaMemoryAskInstructions("prima");
    expect(before).not.toContain("SUPERATE:");
    expect(before).not.toContain("fino in fondo");
    expect(before).not.toContain("vicini, ognuno");
    const order = (time: "prima" | "dopo") =>
      (koalaMemoryTools(time)[0]!.inputSchema as { properties: Record<string, unknown> }).properties
        .ordine;
    expect(order("dopo")).toBeDefined();
    expect(order("prima")).toBeUndefined();
  });
});
