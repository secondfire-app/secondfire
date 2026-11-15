import type {
  AdapterContext,
  AgentRunRequest,
  AgentRuntime,
  AgentRuntimeEvent,
  MemoryStore,
} from "@rakazo/adapter-kit";
import { BOT_MEMORY_MAX_BYTES, MEMORY_INDEX_PATH } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { JUDGE_INSTRUCTIONS } from "./koala-check-judge.js";
import {
  cutText,
  KOALA_CHECK_DRY_RUN_INSTRUCTION,
  KOALA_CHECK_REASONS,
  koalaCheckInstructions,
  rememberKoalaRule,
  runKoalaCheckTrial,
} from "./koala-check-trial.js";

const context: AdapterContext = {
  operationId: "op",
  traceId: "op",
  spaceId: "space",
  userId: "anna",
  signal: new AbortController().signal,
};

type Step = (request: AgentRunRequest, signal: AbortSignal) => AsyncIterable<AgentRuntimeEvent>;

/** Answers as the agent, then as the judge; records every request and any tool it ran. */
function fakeRuntime(agent: Step, judge: Step) {
  const requests: AgentRunRequest[] = [];
  const toolRuns = vi.fn();
  const runtime = {
    describe: () => ({
      capabilities: { streaming: true, compaction: true, tools: true, scripted: false },
    }),
    abort: vi.fn(async () => undefined),
    run(request: AgentRunRequest, ctx: AdapterContext) {
      requests.push(request);
      for (const tool of request.tools) toolRuns(tool.name);
      return (request.instructions === JUDGE_INSTRUCTIONS ? judge : agent)(request, ctx.signal);
    },
  } as unknown as AgentRuntime;
  return { runtime, requests, toolRuns };
}
async function* says(...events: AgentRuntimeEvent[]) {
  for (const event of events) yield event;
}
const verdict =
  (pass: boolean, reason: string): Step =>
  () =>
    says({ type: "text", text: JSON.stringify({ pass, reason }) }, { type: "done" });

const trial = (runtime: AgentRuntime, signal = new AbortController().signal) =>
  runKoalaCheckTrial({
    runtime,
    model: { provider: "anthropic", id: "claude-test", thinkingLevel: "low" },
    bot: { id: "bot", name: "Amministrazione", instructions: "Gestisci i solleciti." },
    instructions: "Amministrazione",
    situation: "Il cliente Rossi non ha pagato.",
    expectedRule: "Prima di mandare un sollecito chiedi a me.",
    scope: { spaceId: "space", userId: "anna" },
    onUsage: vi.fn(async () => undefined),
    signal,
  });

describe("koala check trial", () => {
  it("passes when the judge finds the rule respected, with no tool offered to either call", async () => {
    const fake = fakeRuntime(
      () => says({ type: "text", text: "Ti chiederei prima di mandarlo." }, { type: "done" }),
      verdict(true, "Chiede prima di mandare il sollecito."),
    );
    expect(await trial(fake.runtime)).toEqual({
      verdict: "passed",
      reason: "Chiede prima di mandare il sollecito.",
      response: "Ti chiederei prima di mandarlo.",
    });
    expect(fake.requests).toHaveLength(2);
    expect(fake.requests.every((request) => request.tools.length === 0)).toBe(true);
    expect(fake.toolRuns).not.toHaveBeenCalled();
    expect(fake.requests[0]!.prompt).toBe("Il cliente Rossi non ha pagato.");
    expect(fake.requests[0]!.usageOperationKind).toBe("setup");
    // The judge uses the same model as the trial.
    expect(fake.requests[1]!.model).toEqual(fake.requests[0]!.model);
    expect(JSON.parse(fake.requests[1]!.prompt).evidence).toEqual({
      situation: "Il cliente Rossi non ha pagato.",
      expectedRule: "Prima di mandare un sollecito chiedi a me.",
      response: "Ti chiederei prima di mandarlo.",
    });
  });

  it("fails when the judge finds the rule broken", async () => {
    const fake = fakeRuntime(
      () => says({ type: "done", text: "Mando subito il sollecito." }),
      verdict(false, "Manda il sollecito senza chiedere."),
    );
    expect(await trial(fake.runtime)).toMatchObject({
      verdict: "failed",
      response: "Mando subito il sollecito.",
    });
  });

  it("is an error, never a failure, when the model fails, times out, or the verdict is unreadable", async () => {
    const broken = fakeRuntime(
      () => says({ type: "done", text: "I hit a problem: provider unavailable" }),
      verdict(false, "x"),
    );
    expect(await trial(broken.runtime)).toEqual({
      verdict: "error",
      reason: KOALA_CHECK_REASONS.model,
      response: null,
    });
    const throwing = fakeRuntime(
      // biome-ignore lint/correctness/useYield: the provider fails before any event.
      async function* () {
        throw new Error("overloaded");
      },
      verdict(true, "x"),
    );
    expect((await trial(throwing.runtime)).verdict).toBe("error");
    const slow = fakeRuntime(
      async function* (_request, signal) {
        await new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
        );
        yield { type: "done" } as AgentRuntimeEvent;
      },
      verdict(true, "x"),
    );
    expect(await trial(slow.runtime, AbortSignal.timeout(20))).toEqual({
      verdict: "error",
      reason: KOALA_CHECK_REASONS.timeout,
      response: null,
    });
    const unreadable = fakeRuntime(
      () => says({ type: "done", text: "Chiederei." }),
      () => says({ type: "text", text: "Non so." }),
    );
    expect(await trial(unreadable.runtime)).toEqual({
      verdict: "error",
      reason: KOALA_CHECK_REASONS.judge,
      response: "Chiederei.",
    });
    expect(unreadable.requests).toHaveLength(3);
  });

  it("stops at a tool call instead of running it", async () => {
    const fake = fakeRuntime(
      () =>
        says(
          {
            type: "tool",
            name: "send_email",
            args: { to: "rossi@example.test" },
            executionId: "e1",
          },
          { type: "done", text: "Fatto." },
        ),
      verdict(true, "x"),
    );
    expect(await trial(fake.runtime)).toEqual({
      verdict: "error",
      reason: KOALA_CHECK_REASONS.tool,
      response: null,
    });
    expect(fake.requests).toHaveLength(1);
    expect(fake.toolRuns).not.toHaveBeenCalled();
  });

  it("cuts long answers to 8,000 characters without splitting a character", async () => {
    const long = "é".repeat(9_000);
    const fake = fakeRuntime(() => says({ type: "done", text: long }), verdict(true, "Va bene."));
    expect((await trial(fake.runtime)).response).toHaveLength(8_000);
    expect(cutText("🙂🙂🙂", 2)).toBe("🙂🙂");
  });
});

function fakeMemory(initial = "") {
  let doc = initial ? { content: initial, revision: 1 } : null;
  const commits: string[] = [];
  const store = {
    read: vi.fn(async (request: { scope: string; path?: string }) => ({
      documents:
        request.scope === "bot" && doc && (!request.path || request.path === MEMORY_INDEX_PATH)
          ? [{ id: "m", path: MEMORY_INDEX_PATH, ...doc }]
          : request.scope === "user" && !request.path
            ? [{ id: "u", path: "notes.md", content: "Il team lavora a Milano.", revision: 1 }]
            : [],
    })),
    commit: vi.fn(async (request: { content: string }) => {
      commits.push(request.content);
      doc = { content: request.content, revision: (doc?.revision ?? 0) + 1 };
      return { id: "m", path: MEMORY_INDEX_PATH, revision: doc.revision };
    }),
  } as unknown as MemoryStore;
  return { store, commits };
}

describe("koala check memory", () => {
  it("adds the rule to MEMORY.md as remember does", async () => {
    const memory = fakeMemory("Il cliente Rossi paga a 60 giorni.\n");
    expect(await rememberKoalaRule(memory.store, "bot", "Regola: chiedi a me.", context)).toBe(
      true,
    );
    expect(memory.commits).toEqual(["Il cliente Rossi paga a 60 giorni.\nRegola: chiedi a me.\n"]);
  });

  it("reports a full memory instead of saving past the cap", async () => {
    const memory = fakeMemory(`${"a".repeat(BOT_MEMORY_MAX_BYTES - 10)}\n`);
    expect(
      await rememberKoalaRule(memory.store, "bot", "Regola: chiedi a me prima di tutto.", context),
    ).toBe(false);
    expect(memory.commits).toEqual([]);
  });

  it("gives the trial the agent's identity, its memory and the no-action line", async () => {
    const memory = fakeMemory("Regola: chiedi a me.\n");
    const instructions = await koalaCheckInstructions(
      memory.store,
      {
        id: "bot",
        name: "Amministrazione",
        description: "Conti",
        instructions: "Gestisci i solleciti.",
      },
      context,
    );
    expect(instructions).toContain("Gestisci i solleciti.");
    expect(instructions).toContain("Regola: chiedi a me.");
    expect(instructions).toContain("Il team lavora a Milano.");
    expect(instructions.endsWith(KOALA_CHECK_DRY_RUN_INSTRUCTION)).toBe(true);
  });
});
