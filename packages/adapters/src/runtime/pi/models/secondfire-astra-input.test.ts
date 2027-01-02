import type { Api, Context, Message, Model } from "@earendil-works/pi-ai";
import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { describe, expect, it } from "vitest";
import { createRuntimeContextPolicy } from "../../context/runtime-context.js";
import { inputCeilingReserve, OPENAI_ASTRA_MAX_INPUT_TOKENS } from "./secondfire-astra-input.js";

const WINDOW = 1_050_000;
const SMALL_OUTPUT = 4_096;

function card(provider: string, id = "gpt-6.3-astra"): Model<Api> {
  return {
    id,
    provider,
    api: "openai-responses",
    baseUrl: "https://api.openai.com/v1",
    contextWindow: WINDOW,
    maxTokens: 128_000,
  } as Model<Api>;
}

function request(provider: string, id = "gpt-6.3-astra", history = ""): AgentRunRequest {
  return {
    botId: "bot",
    threadId: "thread",
    runId: "run",
    instructions: "Stable instructions",
    prompt: "Current objective",
    history: history
      ? [
          {
            id: "older",
            createdAt: "2026-01-01T00:00:00Z",
            role: "user",
            content: history,
          },
        ]
      : [],
    tools: [],
    contextStrategy: "retrieval",
    model: { provider, id, contextWindow: WINDOW },
  };
}

function context(history: string, saved = false): Context {
  const older = {
    role: "user",
    content: history,
    timestamp: 0,
    ...(saved ? { rakazoHistory: true, rakazoMessageId: "older" } : {}),
  } as Message;
  return {
    systemPrompt: "Stable instructions",
    tools: [],
    messages: [older, { role: "user", content: "Current objective", timestamp: 1 }],
  };
}

describe("OpenAI Astra input ceiling", () => {
  it("raises only the API-key reserve up to the published input cap", () => {
    const astra = { provider: "openai", id: "gpt-6.3-astra" };
    expect(inputCeilingReserve(astra, WINDOW, 32_768)).toBe(WINDOW - OPENAI_ASTRA_MAX_INPUT_TOKENS);
    expect(inputCeilingReserve(astra, WINDOW, 200_000)).toBe(200_000);
    expect(inputCeilingReserve(astra, 800_000, SMALL_OUTPUT)).toBe(SMALL_OUTPUT);
    expect(
      inputCeilingReserve({ provider: "openai-codex", id: "gpt-6.3-astra" }, WINDOW, 32_768),
    ).toBe(32_768);
    expect(
      inputCeilingReserve({ provider: "openrouter", id: "openai/gpt-6.3-astra" }, WINDOW, 32_768),
    ).toBe(32_768);
    expect(inputCeilingReserve({ provider: "openai", id: "gpt-6" }, WINDOW, 32_768)).toBe(32_768);
  });

  it("counts remaining Astra input from 922,000 even when output reserve is small", () => {
    const model = card("openai");
    const policy = createRuntimeContextPolicy(request("openai"));
    policy.prepareContext(context("short history"), model, SMALL_OUTPUT);
    const estimated = policy.getDecision()!.estimatedInputTokens;
    expect(policy.remainingInputTokens(model, SMALL_OUTPUT) + estimated).toBe(
      OPENAI_ASTRA_MAX_INPUT_TOKENS,
    );
  });

  it("drops Astra history once estimated input would pass 922,000", () => {
    const history = "1".repeat(930_000);
    const model = card("openai");
    const policy = createRuntimeContextPolicy(request("openai", "gpt-6.3-astra", history));
    const prepared = policy.prepareContext(context(history, true), model, SMALL_OUTPUT);
    expect(prepared.messages.some((message) => message.content === history)).toBe(false);
    expect(policy.getDecision()!.estimatedInputTokens).toBeLessThanOrEqual(
      OPENAI_ASTRA_MAX_INPUT_TOKENS,
    );
  });

  it("keeps the same history for another OpenAI model with the same window", () => {
    const history = "1".repeat(930_000);
    const model = card("openai", "gpt-6");
    const policy = createRuntimeContextPolicy(request("openai", "gpt-6", history));
    const prepared = policy.prepareContext(context(history, true), model, SMALL_OUTPUT);
    expect(prepared.messages.some((message) => message.content === history)).toBe(true);
    expect(policy.getDecision()!.estimatedInputTokens).toBeGreaterThan(
      OPENAI_ASTRA_MAX_INPUT_TOKENS,
    );
  });
});
