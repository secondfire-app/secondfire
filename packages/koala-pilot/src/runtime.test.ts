import type { AgentRuntime } from "@rakazo/adapter-kit";
import { describe, expect, it } from "vitest";
import { guardedPilotRuntime, pilotModelFetch, pilotToolRefusal } from "./runtime.js";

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

  it("applies the same tool restriction in the pilot runtime", () => {
    expect(pilotToolRefusal(true)).toMatchObject({ code: "koala_pilot_tool_forbidden" });
    expect(pilotToolRefusal(false)).toBeUndefined();
  });
});
