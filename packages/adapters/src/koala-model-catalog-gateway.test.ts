import type { Api, Model, MutableModels } from "@earendil-works/pi-ai";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import { ModelAccountError } from "@rakazo/adapter-kit";
import type { ModelCatalogEntry } from "@rakazo/contracts";
import { koalaModelDenialText } from "@rakazo/contracts";
import { normalizeRunError } from "@rakazo/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatConnectionModels, usableChatModel } from "./koala-chat-model-catalog.js";
import { koalaModelsByPrice } from "./koala-memory-keeper-model.js";
import {
  KoalaModelDeniedError,
  KoalaModelGateway,
  koalaAdmitAllRule,
} from "./koala-model-gateway.js";
import {
  allowedModelProviderCatalog,
  koalaAllowedModels,
  koalaGatewayAdmits,
  koalaModelChoiceError,
  koalaModelDenialMessage,
  koalaPickerAdmits,
  koalaTargetDenial,
} from "./model-provider-policy.js";
import { serializeModelSecret } from "./models/model-secret.js";
import {
  addKoalaCatalogModels,
  KOALA_CATALOG_ADDITION_IDS,
} from "./runtime/pi/models/koala-catalog-models.js";
import { listPiCatalog } from "./runtime/pi/models/pi-models.js";
import { modelFailure } from "./runtime/pi/pi-runtime-errors.js";
import { createRuntimeModels, modelsForRequest } from "./runtime/pi/pi-runtime-models.js";

// Koala fork (20/11/2026): the selector offers only what Koala Gateway admits, the catalog has the
// subscriptions' current models, and a refused model is named with why and what instead.
const SUBSCRIPTIONS = "openai-codex:oauth,anthropic:oauth,xai:oauth";
beforeEach(() => {
  vi.stubEnv("KOALA_MODEL_PROVIDERS", SUBSCRIPTIONS);
  vi.stubEnv("KOALA_MODEL_IDS", "");
});
afterEach(() => vi.unstubAllEnvs());

const entry = (provider: string, id: string) =>
  listPiCatalog().find((item) => item.provider === provider && item.id === id);

describe("catalog additions", () => {
  // Values from pi-ai 1.6.0's catalog data (dist/providers/data/<provider>.json); each has the
  // same reasoning levels there as the bundled sibling named here.
  it.each([
    ["openai-codex", "gpt-6.2-astra", 272_000, "gpt-6-astra"],
    ["openai-codex", "gpt-6.2-sol", 500_000, "gpt-6.1-sol"],
    ["anthropic", "claude-fable-5-2", 1_000_000, "claude-fable-5-1"],
  ] as const)("lists %s/%s with the source's data", (provider, id, contextWindow, sibling) => {
    const listed = entry(provider, id);
    expect(listed).toMatchObject({
      auth: expect.stringMatching(/^(?:oauth|both)$/),
      images: true,
      reasoning: true,
      contextWindow,
      maxTokens: 128_000,
    });
    const levels = entry(provider, sibling)?.thinkingLevels;
    expect(levels?.length).toBeGreaterThan(0);
    expect(listed?.thinkingLevels).toEqual(levels);
    const model = modelsForRequest(
      { model: { provider, id } } as Parameters<typeof modelsForRequest>[0],
      provider,
    ).getModel(provider, id);
    expect(model?.input).toContain("image");
    expect(getSupportedThinkingLevels(model!)).toEqual(levels);
    expect(koalaTargetDenial(provider, id, "oauth")).toBeUndefined();
    expect(koalaAllowedModels()).toContainEqual(expect.objectContaining({ provider, id }));
  });

  it("keeps Anthropic's silent fallback out of the added Fable model", () => {
    const fable = modelsForRequest(
      { model: { provider: "anthropic", id: "claude-fable-5-2" } } as Parameters<
        typeof modelsForRequest
      >[0],
      "anthropic",
    ).getModel("anthropic", "claude-fable-5-2") as Model<"anthropic-messages"> | undefined;
    expect(fable?.compat).not.toHaveProperty("allowedFallbackModels");
  });

  // Koala fork, unione 20/11/2026: phase 1 forbids a silent fallback. Anthropic's
  // `allowedFallbackModels` lets its server answer with another model, which Koala Gateway never
  // sees; the bundled claude-fable-5 carries it, and every catalog Koala builds drops it.
  it("drops Anthropic's silent fallback from every model of every catalog Koala builds", () => {
    const fallbackIds = (models: MutableModels) =>
      (models.getProviders?.() ?? []).flatMap((provider) =>
        provider
          .getModels()
          .filter((model) => {
            const compat = model.compat as { allowedFallbackModels?: unknown[] } | undefined;
            return compat?.allowedFallbackModels !== undefined;
          })
          .map((model) => `${provider.id}/${model.id}`),
      );
    // The bundled catalog really carries it, so this check proves the removal.
    expect(fallbackIds(builtinModels())).toContain("anthropic/claude-fable-5");
    expect(fallbackIds(createRuntimeModels())).toEqual([]);
    const fable = modelsForRequest(
      { model: { provider: "anthropic", id: "claude-fable-5" } } as Parameters<
        typeof modelsForRequest
      >[0],
      "anthropic",
    ).getModel("anthropic", "claude-fable-5") as Model<"anthropic-messages"> | undefined;
    expect(fable?.id).toBe("claude-fable-5");
    expect(fable?.compat).not.toHaveProperty("allowedFallbackModels");
    // The rest of the model's own settings stay as the catalog has them.
    const bundled = builtinModels().getModel("anthropic", "claude-fable-5") as
      | Model<"anthropic-messages">
      | undefined;
    const { allowedFallbackModels: _dropped, ...kept } = bundled?.compat ?? {};
    expect(fable?.compat).toEqual(kept);
  });

  it("prices the added models for the memory keeper like the rest of the catalog", () => {
    const astra = koalaModelsByPrice().find((model) => model.id === "gpt-6.2-astra");
    expect(astra?.price).toBe(48);
  });

  it("leaves a model the bundled catalog already lists as it is", () => {
    const bundled = builtinModels();
    const codex = bundled.getProvider("openai-codex")!;
    const own = { ...codex.getModels()[0]!, id: "gpt-6.2-astra", name: "Bundled Astra" };
    const listed = [
      ...codex.getModels().filter((model) => !["gpt-6.2-astra", "gpt-6.2-sol"].includes(model.id)),
      own,
    ];
    const setProvider = vi.fn();
    const models = {
      getProvider: (id: string) =>
        id === "openai-codex" ? { ...codex, getModels: () => listed } : undefined,
      setProvider,
    } as unknown as MutableModels;
    addKoalaCatalogModels(models);
    const added = setProvider.mock.calls.flatMap(([provider]) =>
      (provider as { getModels: () => Model<Api>[] }).getModels(),
    );
    // The bundled entry stays the only one; the one Koala adds is not stacked on it.
    expect(added.filter((model) => model.id === "gpt-6.2-astra")).toEqual([own]);
    expect(KOALA_CATALOG_ADDITION_IDS).toContainEqual({
      provider: "openai-codex",
      id: "gpt-6.2-sol",
    });
  });
});

describe("selector aligned with Koala Gateway", () => {
  const liveOnly: ModelCatalogEntry = {
    ...entry("openai-codex", "gpt-6-astra")!,
    id: "gpt-9-only-in-the-live-list",
    label: "GPT-9 (live)",
    live: true,
  };

  it("offers only what the Gateway admits, by its own check", () => {
    const catalog = allowedModelProviderCatalog([...listPiCatalog(), liveOnly]);
    expect(catalog.some((item) => item.id === liveOnly.id)).toBe(false);
    expect(catalog.some((item) => item.id === "gpt-6.2-astra")).toBe(true);
    for (const item of catalog.filter((item) => !item.placeholder))
      expect(koalaGatewayAdmits(item.provider, item.id)).toBe(true);
    vi.stubEnv("KOALA_MODEL_IDS", "gpt-6-astra");
    expect(
      allowedModelProviderCatalog(listPiCatalog())
        .filter((item) => !item.placeholder)
        .map((item) => item.id),
    ).toEqual(["gpt-6-astra"]);
  });

  it("keeps pickers unrestricted with no provider allowlist, as before", () => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "");
    expect(koalaPickerAdmits("openai-codex", liveOnly.id)).toBe(true);
    expect(koalaModelChoiceError("openai-codex", liveOnly.id)).toBeUndefined();
    expect(allowedModelProviderCatalog([liveOnly])).toEqual([liveOnly]);
  });

  it("leaves a live-only model out of a connection's chat menu and its saved choice", () => {
    const plaintext = serializeModelSecret({
      kind: "oauth",
      credential: { type: "oauth", access: "invented", refresh: "invented", expires: 1 },
    });
    const credential = {
      id: "invented-connection",
      provider: "openai-codex",
      label: "ChatGPT",
      defaultModel: null,
      thinkingLevel: null,
    } as unknown as Parameters<typeof chatConnectionModels>[0];
    const state = chatConnectionModels(credential, plaintext, [...listPiCatalog(), liveOnly]);
    const ids = state.models.map((model) => model.modelId);
    expect(ids).toContain("gpt-6.2-astra");
    expect(ids).not.toContain(liveOnly.id);
    const choice = { provider: "openai-codex", modelId: liveOnly.id, credentialId: credential.id };
    expect(usableChatModel(state, choice, [...listPiCatalog(), liveOnly])).toBeUndefined();
    expect(
      usableChatModel(state, { ...choice, modelId: "gpt-6.2-astra" }, listPiCatalog()),
    ).toMatchObject({ modelId: "gpt-6.2-astra" });
  });

  it("refuses to save a model the Gateway would refuse, saying why and what instead", () => {
    expect(koalaModelChoiceError("openai-codex", "gpt-6.2-astra")).toBeUndefined();
    const error = koalaModelChoiceError("openai-codex", liveOnly.id);
    expect(error).toMatch(
      /^Koala Gateway non ammette questo modello\. Il modello openai-codex\/gpt-9-only-in-the-live-list non è nel catalogo di Koala/,
    );
    expect(error).toContain("Scegli al suo posto");
    expect(error).not.toContain("non gli ha mandato nulla");
  });
});

describe("refusal message", () => {
  it("names the model, why, no fallback, and the same provider's admitted models", () => {
    const message = koalaModelDenialMessage(
      "openai-codex",
      "gpt-9-future",
      "fuori catalogo",
      "oauth",
    );
    expect(message).toMatch(
      /^Koala Gateway: fuori catalogo\. Il modello openai-codex\/gpt-9-future non è nel catalogo di Koala/,
    );
    expect(message).toContain("non ha provato un altro modello al suo posto");
    const choose = message.slice(message.indexOf("Scegli al suo posto"));
    expect(choose).toContain(entry("openai-codex", "gpt-6.2-astra")!.label);
    expect(choose).not.toContain(entry("anthropic", "claude-opus-5")!.label);
    // Ten Codex models: eight named, the rest counted.
    expect(choose).toContain("(e altri 2 nel menu del modello)");
  });

  it("lists every admitted model when the provider has none", () => {
    vi.stubEnv("KOALA_MODEL_IDS", "claude-opus-5");
    const message = koalaModelDenialMessage("openai-codex", "gpt-6-astra", "ID escluso", "oauth");
    expect(message).toContain("chi gestisce questa installazione");
    expect(message).toContain(`questo modello: ${entry("anthropic", "claude-opus-5")!.label}.`);
  });

  it("is what the Gateway throws, while the log keeps the short reason", async () => {
    const store = {
      begin: vi.fn().mockResolvedValue(undefined),
      end: vi.fn().mockResolvedValue(undefined),
    };
    const gateway = new KoalaModelGateway(store, koalaAdmitAllRule);
    const send = vi.fn(async () => "never sent");
    const refused = await gateway
      .call(
        {
          userId: "invented-person",
          spaceId: "invented-space",
          provider: "openai-codex",
          model: "gpt-9-future",
          method: "oauth",
          purpose: "answer",
        },
        send,
      )
      .catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(KoalaModelDeniedError);
    expect((refused as Error).message).toBe(
      koalaModelDenialMessage("openai-codex", "gpt-9-future", "fuori catalogo", "oauth"),
    );
    expect(send).not.toHaveBeenCalled();
    expect(store.begin).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "fuori catalogo", requestedModel: "gpt-9-future" }),
    );
    // The same call with the added model goes.
    await gateway.call(
      {
        userId: "invented-person",
        spaceId: "invented-space",
        provider: "openai-codex",
        model: "gpt-6.2-astra",
        method: "oauth",
        purpose: "answer",
      },
      send,
    );
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("reads in the chat as the explanation, with choosing a model as the fix", () => {
    const message = koalaModelDenialMessage(
      "openai-codex",
      "gpt-9-future",
      "fuori catalogo",
      "oauth",
    );
    const explanation = koalaModelDenialText(message)!;
    expect(explanation).toMatch(/^Il modello openai-codex\/gpt-9-future/);
    expect(normalizeRunError(message)).toMatchObject({
      summary: explanation,
      details: message,
      recovery: "model",
    });
    // A refusal the person fixes by choosing a model, not a server fault.
    expect(
      modelFailure(message, message, { provider: "openai-codex", primaryProvider: "openai-codex" }),
    ).toBeInstanceOf(ModelAccountError);
    expect(koalaModelDenialText("Koala Gateway: livello Privato non ammesso.")).toBeUndefined();
  });
});
