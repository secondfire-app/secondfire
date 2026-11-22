import type { AgentRunRequest } from "@rakazo/adapter-kit";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { protocolFixtureGateway } from "../../koala-protocol.test-support.js";

/**
 * Koala fork, file dei risultati in chat (22/11/2026): when the model answers and would stop, the
 * run may give it one more message of the same turn (the reminder for «te l'ho allegato» with no
 * file). The agent loop is replaced by one that plays the turn's end to the runtime's listener.
 */
type TurnEnd = {
  type: "turn_end";
  message: Record<string, unknown>;
  toolResults: unknown[];
};
const loop = vi.hoisted(() => ({
  turnEnd: undefined as TurnEnd | undefined,
  queued: false,
  followUps: [] as Array<{ role: string; content: string }>,
}));

vi.mock("@earendil-works/pi-agent-core", () => ({
  Agent: class {
    state = { errorMessage: undefined, messages: [] };
    private listener: ((event: unknown) => unknown) | undefined;
    subscribe(listener: (event: unknown) => unknown) {
      this.listener = listener;
    }
    hasQueuedMessages() {
      return loop.queued;
    }
    followUp(message: { role: string; content: string }) {
      loop.followUps.push(message);
    }
    steer() {}
    async prompt() {
      if (loop.turnEnd) await this.listener?.(loop.turnEnd);
    }
    async waitForIdle() {}
    abort() {}
  },
}));

vi.mock("@earendil-works/pi-ai/providers/all", () => ({
  builtinModels: () => ({
    getModel: (_provider: string, modelId: string) => ({ provider: "test", id: modelId }),
    streamSimple: () => {
      throw new Error("provider should not be called");
    },
  }),
}));

vi.mock("./models/pi-local-provider.js", () => ({
  registerLocalProvider: (models: unknown) => models,
}));

vi.mock("./models/pi-openai-compatible-provider.js", () => ({
  OPENAI_COMPATIBLE_PROVIDER_ID: "openai-compatible",
  registerOpenAiCompatibleCatalog: (models: unknown) => models,
  registerOpenAiCompatibleRuntime: (models: unknown) => models,
}));

import { PiAgentRuntime } from "./pi-runtime.js";

async function run(beforeStop: AgentRunRequest["beforeStop"]) {
  const request: AgentRunRequest = {
    botId: "bot",
    threadId: "thread",
    runId: "run",
    prompt: "Preparami il preventivo.",
    instructions: "test",
    history: [],
    tools: [],
    model: { provider: "test", id: "before-stop-test-model" },
    beforeStop,
  };
  for await (const _event of new PiAgentRuntime({ gateway: protocolFixtureGateway }).run(request, {
    operationId: "before-stop-test",
    traceId: "before-stop-test",
    spaceId: "workspace",
    userId: "user",
    signal: new AbortController().signal,
  })) {
    // Drain the turn.
  }
}

const answer = (text: string, more: Record<string, unknown> = {}): TurnEnd => ({
  type: "turn_end",
  message: { role: "assistant", content: [{ type: "text", text }], stopReason: "stop", ...more },
  toolResults: [],
});

describe("Koala: one more message when the model would stop", () => {
  beforeEach(() => {
    loop.turnEnd = undefined;
    loop.queued = false;
    loop.followUps = [];
  });

  it("gives the model the run's reminder as the next message of the same turn", async () => {
    loop.turnEnd = answer("Te l'ho allegato qui sotto.");
    const beforeStop = vi.fn(async () => "Promemoria: allegalo o di' che non c'è.");
    await run(beforeStop);
    expect(beforeStop).toHaveBeenCalledExactlyOnceWith("Te l'ho allegato qui sotto.");
    expect(loop.followUps).toEqual([
      expect.objectContaining({ role: "user", content: "Promemoria: allegalo o di' che non c'è." }),
    ]);
  });

  it("ends the turn when the run has nothing to add", async () => {
    loop.turnEnd = answer("Ecco il riassunto in cinque righe.");
    const beforeStop = vi.fn(async () => undefined);
    await run(beforeStop);
    expect(beforeStop).toHaveBeenCalledOnce();
    expect(loop.followUps).toEqual([]);
  });

  it("does not ask while the turn still works: a tool call, or a message already waiting", async () => {
    const beforeStop = vi.fn(async () => "Promemoria");
    loop.turnEnd = {
      ...answer("Te l'ho allegato."),
      message: {
        role: "assistant",
        stopReason: "toolUse",
        content: [
          { type: "text", text: "Te l'ho allegato." },
          { type: "toolCall", id: "call-1", name: "attach_file", arguments: { path: "a.pdf" } },
        ],
      },
      toolResults: [{ role: "toolResult", toolCallId: "call-1", content: [] }],
    };
    // This loop stops after the tool turn, which the runtime reports as a missing final answer.
    await run(beforeStop).catch(() => undefined);
    loop.turnEnd = answer("Te l'ho allegato.");
    loop.queued = true;
    await run(beforeStop);
    expect(beforeStop).not.toHaveBeenCalled();
    expect(loop.followUps).toEqual([]);
  });

  it("does not ask over an answer cut short or a provider failure", async () => {
    const beforeStop = vi.fn(async () => "Promemoria");
    loop.turnEnd = answer("Te l'ho allegato qui", { stopReason: "length" });
    await run(beforeStop);
    loop.turnEnd = answer("", { stopReason: "error", errorMessage: "provider down" });
    await run(beforeStop).catch(() => undefined);
    expect(beforeStop).not.toHaveBeenCalled();
  });
});
