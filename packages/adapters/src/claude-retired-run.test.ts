import type { AgentRunRequest } from "@rakazo/adapter-kit";
import { UNAVAILABLE_SUBSCRIPTION_MESSAGE } from "@rakazo/contracts";
import { normalizeRunError, userRunError } from "@rakazo/core";
import { createLogger, createTestSink, getLogger, installLogger } from "@rakazo/logging";
import { afterEach, expect, it, vi } from "vitest";
import { protocolFixtureGateway } from "./koala-protocol.test-support.js";
import { serializeTurnCheckpoint } from "./runs/turn/turn-checkpoint.js";
import { PiAgentRuntime } from "./runtime/pi/pi-runtime.js";

afterEach(() => vi.unstubAllGlobals());

it.each([false, true])(
  "offers connection recovery for a Claude token misused as an API key (resumed=%s)",
  async (resumed) => {
    const token = "sk-ant-oat-invented-retired-run";
    const fetch = vi.fn(() => {
      throw new Error("Unexpected provider request");
    });
    vi.stubGlobal("fetch", fetch);
    const sink = createTestSink();
    const previousLogger = getLogger();
    installLogger(createLogger({ service: "retired-run-test", sinks: [sink] }));
    const request: AgentRunRequest = {
      botId: "bot-test",
      threadId: "thread-test",
      runId: `run-${resumed}`,
      prompt: "Ciao",
      instructions: "Reply in Italian.",
      history: [],
      tools: [],
      model: {
        provider: "anthropic",
        id: "claude-sonnet-5",
        apiKey: token,
      },
      executeTool: async () => ({ content: [] }),
      ...(resumed
        ? {
            turnCheckpoint: serializeTurnCheckpoint({
              version: 1,
              provider: "anthropic",
              model: "claude-sonnet-5",
              systemPrompt: "Reply in Italian.",
              pendingToolCallId: "saved-call",
              messages: [],
            }),
          }
        : {}),
    };
    let failure: unknown;
    const events: unknown[] = [];
    try {
      for await (const event of new PiAgentRuntime({ gateway: protocolFixtureGateway }).run(
        request,
      ))
        events.push(event);
    } catch (error) {
      failure = error;
    } finally {
      installLogger(previousLogger);
    }
    expect(failure).toBeInstanceOf(Error);
    const saved = userRunError(failure);
    expect(saved).toBe(UNAVAILABLE_SUBSCRIPTION_MESSAGE);
    expect(normalizeRunError(saved)).toMatchObject({
      summary: UNAVAILABLE_SUBSCRIPTION_MESSAGE,
      recovery: "connection",
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.stringify([events, sink.events, saved])).not.toContain(token);
    expect(JSON.stringify([events, sink.events, saved])).not.toContain("invented-refresh");
  },
);
