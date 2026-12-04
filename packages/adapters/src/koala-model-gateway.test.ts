import {
  isModelCredentialRejected,
  isRetryableProviderUnavailable,
  isTransientModelError,
} from "@rakazo/adapter-kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KoalaGatewayCall, KoalaGatewayRule } from "./koala-model-gateway.js";
import {
  KoalaLevelDeniedError,
  KoalaModelDeniedError,
  KoalaModelGateway,
  koalaAdmitAllRule,
  koalaLevelDenialChatText,
  koalaLevelTableRule,
} from "./koala-model-gateway.js";
import { koalaAllowedModels } from "./model-provider-policy.js";

const call: KoalaGatewayCall = {
  userId: "invented-person",
  spaceId: "invented-space",
  botId: "invented-agent",
  provider: "openai-codex",
  model: "gpt-6-luna",
  method: "oauth",
  purpose: "answer",
};
function fixture(rule: KoalaGatewayRule | null = koalaAdmitAllRule) {
  const store = {
    begin: vi.fn().mockResolvedValue(undefined),
    end: vi.fn().mockResolvedValue(undefined),
  };
  const gateway = new KoalaModelGateway(store, rule ?? undefined);
  const send = vi.fn(async () => "contenuto sintetico escluso dal registro");
  return { store, gateway, send };
}
beforeEach(() => {
  vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "openai-codex,anthropic,xai,local");
  vi.stubEnv("RAKAZO_LOCAL_MODELS", "qwen3-64k");
  vi.stubEnv("RAKAZO_LOCAL_MODELS_URL", "http://127.0.0.1:11434/v1");
});
afterEach(() => vi.unstubAllEnvs());
describe("Koala model gateway", () => {
  it.each([
    ["openai-codex", "gpt-6-luna"],
    ["openai-codex", "gpt-6-astra"],
    ["anthropic", "claude-opus-5-5"],
    ["anthropic", "claude-opus-5"],
  ])("admits the owner's compiled model %s/%s with OAuth", async (provider, model) => {
    const { store, gateway, send } = fixture();
    await gateway.call({ ...call, provider, model }, send, () => ({
      inputTokens: 6,
      outputTokens: 2,
      costUsd: 0,
    }));
    expect(store.begin.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0]!);
    expect(store.begin).toHaveBeenCalledWith(
      expect.objectContaining({
        requestedModel: model,
        usedModel: model,
        destination: "esterno",
        reason: null,
      }),
    );
    expect(store.end).toHaveBeenCalledWith(expect.any(String), "completed", expect.any(Number), {
      inputTokens: 6,
      outputTokens: 2,
      costUsd: 0,
    });
    expect(JSON.stringify(store.begin.mock.calls)).not.toContain(await send.mock.results[0]!.value);
  });
  it.each([
    [{ userId: "" }, "identità mancante"],
    [{ spaceId: "" }, "spazio mancante"],
    [{ provider: "google", model: "remote-only" }, "fornitore o metodo non ammesso"],
    [{ provider: "openrouter", model: "remote-only" }, "fornitore o metodo non ammesso"],
    [{ method: "api-key" }, "fornitore o metodo non ammesso"],
    [{ endpoint: "https://invented.example.test/v1" }, "destinatario fuori catalogo"],
    [{ method: undefined }, "credenziale non disponibile"],
    [{ operation: "semantic", model: "", provider: "honcho" }, "modello non verificabile"],
  ] as const)("rejects %j before contacting a provider", async (override, reason) => {
    const { store, gateway, send } = fixture();
    await expect(gateway.call({ ...call, ...override }, send)).rejects.toThrow(reason);
    expect(send).not.toHaveBeenCalled();
    expect(store.begin).toHaveBeenCalledWith(
      expect.objectContaining({
        reason,
        usedModel: null,
        excluded: [expect.objectContaining({ reason })],
      }),
    );
  });
  it("requires a rule and applies the level policy to synthetic data", async () => {
    for (const rule of [null, vi.fn(() => false)]) {
      const { gateway, send } = fixture(rule);
      await expect(gateway.call(call, send)).rejects.toThrow(
        rule ? "regola di livello" : "regola mancante",
      );
      // A call that says nothing of its level is Privato: the level of anything unknown.
      if (rule) expect(rule).toHaveBeenCalledWith(call, "privato", "esterno");
      expect(send).not.toHaveBeenCalled();
    }
  });
  it("records the level of the call: the caller's, its run's, never below Privato", async () => {
    const { store, gateway, send } = fixture();
    await gateway.call(call, send);
    expect(store.begin).toHaveBeenLastCalledWith(expect.objectContaining({ dataLevel: "privato" }));
    await gateway.call({ ...call, dataLevel: "pubblico" }, send);
    expect(store.begin).toHaveBeenLastCalledWith(
      expect.objectContaining({ dataLevel: "pubblico" }),
    );
    // The run's chat holds a Riservato file: every call of the run carries Riservato.
    const runLevel = vi.fn(async () => "riservato" as const);
    const withRun = new KoalaModelGateway({ ...store, runLevel }, koalaAdmitAllRule);
    await withRun.call({ ...call, dataLevel: "pubblico", levelRunId: "invented-run" }, send);
    expect(runLevel).toHaveBeenCalledWith("invented-run");
    expect(store.begin).toHaveBeenLastCalledWith(
      expect.objectContaining({ dataLevel: "riservato" }),
    );
    // A run whose level cannot be read sends nothing.
    runLevel.mockRejectedValueOnce(new Error("registro offline"));
    send.mockClear();
    await expect(withRun.call({ ...call, levelRunId: "invented-run" }, send)).rejects.toThrow(
      "registro delle decisioni non disponibile",
    );
    expect(send).not.toHaveBeenCalled();
  });
  it("blocks Riservato towards a provider a fake rule does not admit, with a clear refusal and no backup", async () => {
    const rules = vi.fn(async (_spaceId: string, level: string) => ({
      level,
      providers: level === "riservato" ? ["local"] : null,
      euOnly: false,
    }));
    // The same check the table rule makes, over an invented table.
    const fakeRule: KoalaGatewayRule = async (target, level) => {
      const rule = await rules(target.spaceId!, level);
      return !rule.providers || rule.providers.includes(target.provider)
        ? true
        : `livello ${level === "riservato" ? "Riservato" : level} non ammesso verso ${target.provider} dalla regola dello spazio`;
    };
    const { store, gateway, send } = fixture(fakeRule);
    await gateway.call({ ...call, dataLevel: "privato" }, send);
    expect(send).toHaveBeenCalledTimes(1);
    const refused = gateway.call({ ...call, dataLevel: "riservato" }, send);
    await expect(refused).rejects.toBeInstanceOf(KoalaLevelDeniedError);
    await expect(refused).rejects.toBeInstanceOf(KoalaModelDeniedError);
    await expect(refused).rejects.toThrow(
      "Koala Gateway: livello Riservato non ammesso verso openai-codex dalla regola dello spazio.",
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(store.begin).toHaveBeenLastCalledWith(
      expect.objectContaining({
        dataLevel: "riservato",
        usedModel: null,
        reason: "livello Riservato non ammesso verso openai-codex dalla regola dello spazio",
      }),
    );
    const text = koalaLevelDenialChatText(
      "Koala Gateway: livello Riservato non ammesso verso openai-codex dalla regola dello spazio.",
    );
    expect(text).toContain(
      "Messaggio non inviato: livello Riservato non ammesso verso openai-codex",
    );
    expect(text).toContain("nessun altro modello è stato provato");
    expect(koalaLevelDenialChatText("Koala Gateway: fuori catalogo.")).toBeUndefined();
  });
  it("reads the space's table: every level admitted today, a provider list or «solo Europa» refuse", async () => {
    const table = new Map<string, { providers: string[] | null; euOnly: boolean }>();
    const db = {
      $executeRaw: vi.fn(),
      $queryRaw: vi.fn(async (_strings: TemplateStringsArray, spaceId: string, level: string) => {
        const rule = table.get(`${spaceId}/${level}`);
        return rule ? [{ level, ...rule, updatedAt: new Date(0) }] : [];
      }),
    };
    const rule = koalaLevelTableRule(db as never);
    expect(await rule(call, "riservato", "esterno")).toBe(true);
    table.set("invented-space/riservato", { providers: ["anthropic"], euOnly: false });
    expect(await rule(call, "riservato", "esterno")).toBe(
      "livello Riservato non ammesso verso openai-codex dalla regola dello spazio",
    );
    expect(await rule({ ...call, provider: "anthropic" }, "riservato", "esterno")).toBe(true);
    expect(await rule(call, "privato", "esterno")).toBe(true);
    table.set("invented-space/privato", { providers: null, euOnly: true });
    expect(await rule(call, "privato", "esterno")).toBe(
      "livello Privato solo su server in Europa, e per openai-codex non è verificabile",
    );
    expect(await rule({ ...call, provider: "local" }, "privato", "locale")).toBe(true);
  });
  it("requires the audit write to succeed before sending", async () => {
    const { store, gateway, send } = fixture();
    store.begin.mockRejectedValueOnce(new Error("registro offline"));
    await expect(gateway.call(call, send)).rejects.toThrow(
      "registro delle decisioni non disponibile",
    );
    expect(send).not.toHaveBeenCalled();
    send.mockRejectedValueOnce(new Error("invented diagnostic"));
    await expect(gateway.call(call, send)).rejects.toThrow("invented diagnostic");
    expect(store.end).toHaveBeenCalledWith(
      expect.any(String),
      "failed",
      expect.any(Number),
      undefined,
    );
  });
  it("preserves requested and actual models on an explicit backup; checks do not mark a model used", async () => {
    const { gateway, store, send } = fixture();
    await gateway.call({ ...call, requestedModel: "primary" }, send);
    expect(store.begin).toHaveBeenCalledWith(
      expect.objectContaining({
        requestedModel: "primary",
        usedModel: call.model,
        excluded: [{ provider: call.provider, model: "primary", reason: "riserva configurata" }],
      }),
    );
    await gateway.check(call);
    expect(store.begin).toHaveBeenLastCalledWith(
      expect.objectContaining({ usedModel: null, reason: null }),
    );
  });
  it("enforces the provider allowlist on every credential", async () => {
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "anthropic");
    const { gateway, send } = fixture();
    for (const method of ["api-key", "oauth"] as const)
      await expect(gateway.call({ ...call, method }, send)).rejects.toThrow(
        "fornitore o metodo non ammesso",
      );
    expect(send).not.toHaveBeenCalled();
  });
  it("admits declared local models on loopback and requires explicit approval for a remote server", async () => {
    const { gateway, store, send } = fixture();
    const target = { ...call, provider: "local", model: "qwen3-64k", method: "api-key" as const };
    expect(koalaAllowedModels()).toContainEqual(
      expect.objectContaining({ provider: "local", id: target.model }),
    );
    for (const host of ["127.0.0.1", "[::1]", "localhost"]) {
      const endpoint = `http://${host}:11434/v1`;
      vi.stubEnv("RAKAZO_LOCAL_MODELS_URL", endpoint);
      await gateway.call({ ...target, endpoint }, send);
      expect(store.begin).toHaveBeenLastCalledWith(
        expect.objectContaining({ destination: "locale" }),
      );
    }
    const endpoint = "https://invented.example/v1";
    await expect(gateway.call({ ...target, endpoint }, send)).rejects.toThrow(
      "destinatario fuori catalogo",
    );
    vi.stubEnv("RAKAZO_LOCAL_MODELS_URL", endpoint);
    await gateway.call({ ...target, endpoint }, send);
    expect(store.begin).toHaveBeenLastCalledWith(
      expect.objectContaining({ destination: "esterno" }),
    );
    await expect(gateway.call({ ...target, endpoint: "http://localhost" }, send)).rejects.toThrow(
      "destinatario fuori catalogo",
    );
  });
  it("applies identity, destination and class policy before sending audio", async () => {
    const { gateway, store, send } = fixture();
    const voice = {
      ...call,
      purpose: "trascrizione",
      provider: "openai-compatible",
      model: "whisper",
      operation: "transcription" as const,
      endpoint: "https://invented.example",
    };
    await expect(gateway.call(voice, send)).rejects.toThrow("vocale non configurato");
    await expect(
      gateway.call({ ...voice, operatorVoiceEndpoint: true, userId: "" }, send),
    ).rejects.toThrow("identità mancante");
    expect(send).not.toHaveBeenCalled();
    await gateway.call({ ...voice, operatorVoiceEndpoint: true }, send);
    expect(store.begin).toHaveBeenLastCalledWith(
      expect.objectContaining({ purpose: "trascrizione", destination: "esterno" }),
    );
    await gateway.call({ ...voice, endpoint: "http://[::1]:19000" }, send);
    expect(store.begin).toHaveBeenLastCalledWith(
      expect.objectContaining({ destination: "locale" }),
    );
  });
});

it("keeps macOS speech local and bars unconfigured remote speech in the owner's deployment", async () => {
  const { gateway, store, send } = fixture();
  const speech = { ...call, operation: "synthesis" as const, purpose: "sintesi vocale" };
  await gateway.call({ ...speech, provider: "macos", model: "say", localProcess: true }, send);
  expect(store.begin).toHaveBeenLastCalledWith(
    expect.objectContaining({ destination: "locale", usedProvider: "macos", usedModel: "say" }),
  );
  const remote = {
    ...speech,
    provider: "openai",
    model: "gpt-4o-mini-tts",
    method: "api-key" as const,
  };
  await expect(gateway.call(remote, send)).rejects.toThrow("non configurato");
  expect(send).toHaveBeenCalledTimes(1);
  await gateway.call({ ...remote, operatorVoiceEndpoint: true }, send);
  expect(store.begin).toHaveBeenLastCalledWith(
    expect.objectContaining({ destination: "esterno", usedProvider: "openai" }),
  );
});

it("audits local knowledge search, operator-configured remote storage and unknown semantic operations", async () => {
  const { gateway, store, send } = fixture();
  const target = {
    ...call,
    provider: "koala_space_memory",
    model: "",
    operation: "mcp" as const,
    purpose: "strumento MCP",
    memoryServer: true,
    endpoint: "http://127.0.0.1:18763",
  };
  await gateway.call(target, send);
  expect(store.begin).toHaveBeenLastCalledWith(
    expect.objectContaining({ destination: "locale", reason: null }),
  );
  const remote = { ...target, endpoint: "https://storage.example.test" };
  await expect(gateway.call(remote, send)).rejects.toThrow("memoria remota non configurata");
  await gateway.call({ ...remote, operatorMemoryEndpoint: true }, send);
  await expect(gateway.call({ ...target, operation: "semantic" }, send)).rejects.toThrow(
    "modello non verificabile",
  );
  expect(send).toHaveBeenCalledTimes(2);
});

it("passes the physical SDK request through admission and records a successful synthetic reply", async () => {
  const { PiAgentRuntime } = await import("./runtime/pi/pi-runtime.js");
  const { gateway, store } = fixture();
  const transport = vi.fn(
    async () =>
      new Response(
        'data: {"id":"example","choices":[{"index":0,"delta":{"role":"assistant","content":"Risposta sintetica."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
        { headers: { "content-type": "text/event-stream" } },
      ),
  );
  const runtime = new PiAgentRuntime({ gateway, modelFetch: transport });
  const invoke = async () => {
    const events = [];
    for await (const event of runtime.run(
      {
        botId: "invented-bot",
        threadId: "invented-thread",
        runId: "invented-run",
        prompt: "dati inventati",
        instructions: "Test",
        history: [],
        tools: [],
        model: { provider: "groq", id: "openai/gpt-oss-120b", apiKey: "invented-key" },
      },
      {
        spaceId: "invented-space",
        userId: "invented-user",
        botId: "invented-bot",
        operationId: "test",
        traceId: "test",
        signal: new AbortController().signal,
      },
    ))
      events.push(event);
    return events;
  };
  await invoke().catch(() => undefined);
  expect(transport).not.toHaveBeenCalled();
  expect(store.begin).toHaveBeenCalledWith(
    expect.objectContaining({ reason: "fornitore o metodo non ammesso", usedModel: null }),
  );
  vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "groq");
  expect(await invoke()).toContainEqual(
    expect.objectContaining({ type: "done", text: "Risposta sintetica." }),
  );
  expect(transport).toHaveBeenCalledTimes(1);
  expect(store.begin).toHaveBeenLastCalledWith(
    expect.objectContaining({
      usedModel: "openai/gpt-oss-120b",
      usedProvider: "groq",
      reason: null,
    }),
  );
  expect(store.end).toHaveBeenLastCalledWith(
    expect.any(String),
    "completed",
    expect.any(Number),
    expect.any(Object),
  );
  expect(JSON.stringify(store.begin.mock.calls)).not.toMatch(/dati inventati|invented-key/);
});

describe("Koala level refusal and backup models", () => {
  it("is not a failure that moves a run to a backup model or retries it", () => {
    // pi-runtime-fallback switches to a backup only on these three: a level refusal is none.
    for (const error of [
      new KoalaLevelDeniedError(
        "Koala Gateway: livello Riservato non ammesso verso anthropic dalla regola dello spazio.",
      ),
      {
        errorMessage:
          "Koala Gateway: livello Riservato solo su server in Europa, e per anthropic non è verificabile.",
      },
    ]) {
      expect(isRetryableProviderUnavailable(error)).toBe(false);
      expect(isModelCredentialRejected(error)).toBe(false);
      expect(isTransientModelError(error)).toBe(false);
    }
  });
});
