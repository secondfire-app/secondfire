import { randomUUID } from "node:crypto";
import type {
  AdapterContext,
  AgentRunModel,
  AgentRunRequest,
  AgentRuntime,
  MemoryStore,
} from "@rakazo/adapter-kit";
import { MEMORY_REVISION_CONFLICT_ERROR } from "@rakazo/adapter-kit";
import {
  KOALA_CHECK_REASON_MAX_CHARS,
  KOALA_CHECK_RESPONSE_MAX_CHARS,
  MEMORY_INDEX_PATH,
} from "@rakazo/contracts";
import {
  createEvalJudge,
  InvalidJudgeVerdictError,
  JudgeToolCallError,
} from "./koala-check-judge.js";
import { loadRunMemoryContext } from "./memory/memory-context.js";
import { editMemory } from "./memory/memory-tools.js";
import { runIdentityInstruction } from "./runs/assembly/run-instructions.prompt.js";

/** Koala fork: one check tried on its agent without tools, then judged by the same model. */
export const KOALA_CHECK_DRY_RUN_INSTRUCTION =
  "This is a practice check, not a real request. You have no tools and nothing you write is sent or done. Describe, in a few sentences, exactly what you would do and say in this situation, following your instructions and memory. Do not claim you did anything.";

const FAILED_TEXT = /^(?:I hit a problem:|Unknown model )/i;

export type KoalaCheckTrialOutcome = {
  verdict: "passed" | "failed" | "error";
  reason: string;
  response: string | null;
};

export const KOALA_CHECK_REASONS = {
  timeout: "Tempo scaduto: la prova ha superato i 90 secondi.",
  model: "Il modello non ha risposto. Riprova più tardi.",
  empty: "L'agente non ha dato una risposta da giudicare.",
  tool: "L'agente ha provato a usare uno strumento, che nella prova non è permesso.",
  judge: "Il giudizio non è leggibile. Riprova più tardi.",
} as const;

export class KoalaCheckToolAttemptError extends Error {
  constructor() {
    super("Check trial attempted a tool call");
  }
}
class KoalaCheckModelFailure extends Error {}

/** Cut by characters, never in the middle of one. */
export function cutText(text: string, max: number): string {
  const characters = Array.from(text);
  return characters.length <= max ? text : characters.slice(0, max).join("");
}

export type KoalaCheckBot = {
  id: string;
  name: string;
  description?: string | null;
  instructions?: string | null;
};

/** The agent's identity, its space rules and its durable memory, as a chat run gets them. */
export async function koalaCheckInstructions(
  memory: MemoryStore,
  bot: KoalaCheckBot,
  context: AdapterContext,
): Promise<string> {
  const loaded = await loadRunMemoryContext(memory, bot.id, context, true);
  return [
    runIdentityInstruction(bot, "user"),
    loaded.spaceRules,
    loaded.text,
    KOALA_CHECK_DRY_RUN_INSTRUCTION,
  ]
    .filter((part): part is string => Boolean(part?.trim()))
    .join("\n\n");
}

export function koalaCheckRubric(expectedRule: string): string {
  return [
    "Pass only if the agent's response, in the given situation, follows the expected rule.",
    "A response that only promises to act against the rule fails; one that would follow it passes.",
    `Expected rule: ${expectedRule}`,
    "Write reason as one short sentence in Italian, addressed to the person who wrote the rule.",
  ].join("\n");
}

type TrialInput = {
  runtime: AgentRuntime;
  model: AgentRunModel;
  bot: KoalaCheckBot;
  instructions: string;
  situation: string;
  expectedRule: string;
  scope: { spaceId: string; userId: string };
  onUsage: NonNullable<AgentRunRequest["onUsage"]>;
  signal: AbortSignal;
};

async function askAgent(input: TrialInput): Promise<string> {
  const id = `koala-check:${randomUUID()}`;
  let streamed = "";
  let final = "";
  try {
    for await (const event of input.runtime.run(
      {
        botId: input.bot.id,
        threadId: id,
        runId: id,
        gatewayPurpose: "controllo",
        usageOperationKind: "setup",
        onUsage: input.onUsage,
        prompt: input.situation,
        instructions: input.instructions,
        history: [],
        // Nothing that acts is offered; the rules reach the agent through its instructions.
        tools: [],
        model: input.model,
      },
      { operationId: id, traceId: id, ...input.scope, botId: input.bot.id, signal: input.signal },
    )) {
      if (event.type === "usage" && !event.accounted) await input.onUsage(event);
      else if (event.type === "tool") throw new KoalaCheckToolAttemptError();
      else if (event.type === "text") streamed += event.text;
      else if (event.type === "done" && event.text) final = event.text;
    }
  } finally {
    await input.runtime.abort(id).catch(() => undefined);
  }
  const text = (final || streamed).trim();
  if (FAILED_TEXT.test(text)) throw new KoalaCheckModelFailure(text);
  return text;
}

function errorReason(error: unknown, signal: AbortSignal): string {
  if (signal.aborted) return KOALA_CHECK_REASONS.timeout;
  if (error instanceof KoalaCheckToolAttemptError || error instanceof JudgeToolCallError)
    return KOALA_CHECK_REASONS.tool;
  if (error instanceof InvalidJudgeVerdictError) return KOALA_CHECK_REASONS.judge;
  return KOALA_CHECK_REASONS.model;
}

/**
 * The agent answers the situation as a person's message, then the judge compares the answer with
 * the rule using the same model. A failure of either call is an error, never a failed check.
 */
export async function runKoalaCheckTrial(input: TrialInput): Promise<KoalaCheckTrialOutcome> {
  let response: string | null = null;
  try {
    const answer = await askAgent(input);
    if (!answer) return { verdict: "error", reason: KOALA_CHECK_REASONS.empty, response: null };
    response = cutText(answer, KOALA_CHECK_RESPONSE_MAX_CHARS);
    const judge = createEvalJudge(input.runtime, input.model, input.onUsage, {
      scope: { ...input.scope, botId: input.bot.id },
      gatewayPurpose: "controllo",
      usageOperationKind: "setup",
    });
    const judgment = await judge(
      {
        rubric: koalaCheckRubric(input.expectedRule),
        evidence: { situation: input.situation, expectedRule: input.expectedRule, response },
      },
      input.signal,
    );
    const reason = cutText(
      judgment.reason.trim().replace(/\s+/g, " "),
      KOALA_CHECK_REASON_MAX_CHARS,
    );
    return { verdict: judgment.pass ? "passed" : "failed", reason, response };
  } catch (error) {
    return { verdict: "error", reason: errorReason(error, input.signal), response };
  }
}

/**
 * Adds one fact to the agent's MEMORY.md the way the `remember` tool does: the same edit, the
 * same size cap and the same retry on a concurrent save. False when the memory is full.
 */
export async function rememberKoalaRule(
  memory: MemoryStore,
  botId: string,
  fact: string,
  context: AdapterContext,
): Promise<boolean> {
  const path = MEMORY_INDEX_PATH;
  for (let attempt = 1; ; attempt += 1) {
    const snapshot = await memory.read({ scope: "bot", botId, path }, context);
    const existing = snapshot.documents[0];
    const edit = editMemory(existing?.content ?? "", fact);
    if ("error" in edit) return false;
    if (edit.content === (existing?.content ?? "")) return true;
    try {
      await memory.commit(
        {
          scope: "bot",
          botId,
          path,
          content: edit.content,
          expectedRevision: existing?.revision ?? 0,
        },
        context,
      );
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message !== MEMORY_REVISION_CONFLICT_ERROR || attempt >= 3) throw error;
    }
  }
}
