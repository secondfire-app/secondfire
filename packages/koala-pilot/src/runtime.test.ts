import type { AgentRuntime } from "@rakazo/adapter-kit";
import { describe, expect, it } from "vitest";
import { guardedPilotRuntime, pilotModelFetch } from "./runtime.js";

const scope = { userId: "ada", spaceId: "acero", botId: "cedro" };
const endpoint = "http://127.0.0.1:49123/v1";
const model = { provider: "local", id: "cedro" };

describe("Koala pilot model egress", () => {
  function run(allowed: boolean, baseUrl = endpoint) {
    const requests: string[] = [];
    const authorize = async (input: unknown) => {
      expect(input).toEqual({ ...scope, modelId: "cedro" });
      return allowed;
    };
    const transport: typeof fetch = async (input) => {
      requests.push(String(input));
      return new Response("ok");
    };
    const runtime: AgentRuntime = {
      describe: () => {
        throw new Error("unexpected describe");
      },
      abort: async () => {},
      async *run() {
        await pilotModelFetch(transport, "cedro", true)(`${baseUrl}/chat/completions`);
        yield { type: "text", text: "ok" };
      },
    };
    const guarded = guardedPilotRuntime(runtime, authorize, { enabled: true, endpoint });
    return {
      execute: () =>
        Array.fromAsync(
          guarded.run(
            {
              botId: scope.botId,
              runId: "run",
              threadId: "thread",
              routineId: "routine",
              prompt: "",
              instructions: "",
              history: [],
              tools: [],
              model,
            },
            scope,
          ),
        ),
      requests,
    };
  }

  it("uses the exact local endpoint for a granted model", async () => {
    const { execute, requests } = run(true);
    await execute();
    expect(requests).toEqual([`${endpoint}/chat/completions`]);
  });

  it("never dispatches a model without current grants", async () => {
    const { execute, requests } = run(false);
    await expect(execute()).rejects.toMatchObject({ code: "KOALA_MODEL_FORBIDDEN" });
    expect(requests).toEqual([]);
  });

  it("never dispatches to a different endpoint", async () => {
    const { execute, requests } = run(true, "http://127.0.0.1:49124/v1");
    await expect(execute()).rejects.toMatchObject({ code: "KOALA_MODEL_FORBIDDEN" });
    expect(requests).toEqual([]);
  });

  it("does not grant ambient model access outside a run", async () => {
    await expect(
      pilotModelFetch(fetch, "cedro", true)(`${endpoint}/chat/completions`),
    ).rejects.toMatchObject({ code: "KOALA_MODEL_FORBIDDEN" });
  });

  it("checks data permissions before a personal subscription reaches its runtime", async () => {
    const request = {
      botId: scope.botId,
      runId: "run",
      threadId: "thread",
      prompt: "invented attachment",
      instructions: "",
      history: [],
      tools: [],
      model: { provider: "codex", id: "sample", billing: "subscription" as const },
    };
    const dispatches: string[] = [];
    const runtime: AgentRuntime = {
      describe: () => {
        throw new Error("unexpected describe");
      },
      abort: async () => {},
      async *run(input) {
        dispatches.push(input.model.provider);
        yield { type: "text", text: "ok" };
      },
    };
    const settings = { enabled: true as const, endpoint };
    const denied = guardedPilotRuntime(
      runtime,
      async () => false,
      settings,
      async () => {
        throw new Error("Riservato");
      },
    );
    await expect(Array.fromAsync(denied.run(request, scope))).rejects.toThrow("Riservato");
    expect(dispatches).toEqual([]);
    const allowed = guardedPilotRuntime(runtime, async () => false, settings);
    await Array.fromAsync(allowed.run(request, scope));
    expect(dispatches).toEqual(["codex"]);
  });
});
