import type { AgentRuntime } from "@secondfire/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  guardedPilotRuntime,
  pilotModelFetch,
  pilotNavLinks,
  pilotSecondfireMemoryEnabled,
  pilotTurn,
} from "./runtime.js";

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

  it("lends a turn's active model for extra calls under the same checks", async () => {
    const checks: Array<[string, Array<string | undefined>]> = [];
    const sent: string[] = [];
    let banned = false;
    const backup = { provider: "codex", id: "backup" };
    const runtime: AgentRuntime = {
      describe: () => {
        throw new Error("unexpected describe");
      },
      abort: async () => {},
      async *run(request) {
        const turn = pilotTurn()!;
        expect(turn.model()).toMatchObject({ id: "sample" });
        await request.claimSteering?.([]);
        await request.beforeModelCall?.(backup);
        expect(turn.model()).toBe(backup);
        const extra = () =>
          Array.fromAsync(
            turn.run(
              async function* (call, context) {
                expect(context).toMatchObject({ ...scope, signal: expect.any(AbortSignal) });
                await call.beforeModelCall?.(call.model);
                sent.push(call.model.id);
                yield { type: "text", text: "ok" };
              },
              turn.model(),
              new AbortController().signal,
            ),
          );
        await Promise.all([extra(), extra()]);
        banned = true;
        await expect(extra()).rejects.toThrow("Riservato");
        yield { type: "text", text: "ok" };
      },
    };
    const guarded = guardedPilotRuntime(
      runtime,
      async () => false,
      { enabled: true, endpoint },
      async (use, request) => {
        if (banned) throw new Error("Riservato");
        checks.push([use.modelId, request.history.map(({ id }) => id)]);
        return undefined;
      },
    );
    expect(pilotTurn()).toBeUndefined();
    await Array.fromAsync(
      guarded.run(
        {
          botId: scope.botId,
          runId: "run",
          threadId: "thread",
          prompt: "",
          instructions: "",
          history: [{ id: "first", role: "user", content: "" }],
          tools: [],
          model: { provider: "codex", id: "sample" },
          claimSteering: async () => [{ messageId: "steered", content: "" }] as never,
        },
        scope,
      ),
    );
    expect(sent).toEqual(["backup", "backup"]);
    // Messages sent while the bot worked count toward the data level of every later call.
    expect(checks.slice(-4)).toEqual(
      Array.from({ length: 4 }, () => ["backup", ["first", "steered"]]),
    );
  });

  it("hides koala-memoria from navLinks without an active organization memory connection (D2)", async () => {
    await expect(pilotSecondfireMemoryEnabled()).resolves.toBe(false);
    vi.stubEnv("KOALA_PILOT", "1");
    try {
      const baseLinks = [
        { id: "custom-acero", label: "Acero", path: "/ext/acero/", trusted: false },
        { id: "koala-memoria", label: "Memoria", path: "/ext/koala-memoria/", trusted: false },
      ];
      const withoutMemory = pilotNavLinks(baseLinks);
      expect(withoutMemory?.map((link) => link.id)).toContain("custom-acero");
      expect(withoutMemory?.map((link) => link.id)).toContain("koala-chats");
      expect(withoutMemory?.map((link) => link.id)).not.toContain("koala-memoria");

      const withMemory = pilotNavLinks(baseLinks, { koalaMemory: true });
      expect(withMemory?.map((link) => link.id)).toContain("koala-memoria");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("hides Officina until Johnny is enabled", () => {
    const base = [{ id: "custom-acero", label: "Acero", path: "/ext/acero/", trusted: false }];
    vi.stubEnv("KOALA_PILOT", "1");
    try {
      vi.stubEnv("KOALA_JOHNNY_ENABLED", "");
      expect(pilotNavLinks(base)?.map((link) => link.id)).not.toContain("koala-officina");
      vi.stubEnv("KOALA_JOHNNY_ENABLED", "false");
      expect(pilotNavLinks(base)?.map((link) => link.id)).not.toContain("koala-officina");
      vi.stubEnv("KOALA_JOHNNY_ENABLED", "true");
      const startup = pilotNavLinks(base);
      expect(startup?.filter((link) => link.id === "koala-officina")).toHaveLength(1);
      expect(pilotNavLinks(startup, { koalaMemory: false })).toEqual(startup);
      const connected = pilotNavLinks(startup, { koalaMemory: true });
      expect(connected?.filter((link) => link.id === "koala-officina")).toHaveLength(1);
      expect(connected?.filter((link) => link.id !== "koala-memoria")).toEqual(startup);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("does not add Officina when the pilot is off", () => {
    vi.stubEnv("KOALA_JOHNNY_ENABLED", "true");
    try {
      const base = [{ id: "custom-acero", label: "Acero", path: "/ext/acero/", trusted: false }];
      expect(pilotNavLinks(base)?.map((link) => link.id)).toEqual(["custom-acero"]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
