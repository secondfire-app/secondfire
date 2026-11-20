import type { Api, Model, MutableModels } from "@earendil-works/pi-ai";

const CODEX_IMAGE_LIMITS = {
  images: { resize: { maxWidth: 2000, maxHeight: 2000, maxBytes: 4_718_592, jpegQuality: 80 } },
};
const CODEX_THINKING = {
  off: null,
  minimal: "low",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
} as const;
const CODEX_COMPAT = {
  supportsOpenAIGrammarTools: true,
  supportsAdditionalTools: true,
  supportsToolSearch: true,
  supportsMidConvoSystemMessages: true,
  supportsMidConvoEffort: true,
};

/**
 * Koala fork (20/11/2026): models the three subscriptions (ChatGPT/Codex, Claude, Grok) offer
 * today by sign-in that pi-ai 1.5.0, the catalog this build ships, does not list yet. Koala
 * Gateway admits only catalog models, so without these a model the provider's own list shows
 * would be refused.
 *
 * Every value is copied from the catalog data of pi-ai 1.6.0 (`dist/providers/data/<provider>.json`,
 * published 20/11/2026): the same generated catalog this build ships, one release later. Context
 * window, output ceiling, image input, reasoning levels, prices and tool compatibility; nothing
 * is invented. xAI has no new model there. Left out on purpose: Anthropic's
 * `allowedFallbackModels`, which lets the provider answer with another model; Koala never falls
 * back without saying so.
 *
 * An entry the bundled catalog already lists is skipped, so updating pi-ai makes these inert;
 * remove them then.
 */
const KOALA_CATALOG_ADDITIONS: ReadonlyArray<Model<Api>> = [
  {
    id: "gpt-6.2-astra",
    name: "GPT-6.2 Astra",
    api: "openai-codex-responses",
    provider: "openai-codex",
    baseUrl: "https://chatgpt.com/backend-api",
    reasoning: true,
    input: ["text", "image"],
    cost: {
      input: 8,
      output: 40,
      cacheRead: 0.4,
      cacheWrite: 10,
      tiers: [{ inputTokensAbove: 272_000, input: 16, output: 60, cacheRead: 0.8, cacheWrite: 20 }],
    },
    contextWindow: 272_000,
    maxTokens: 128_000,
    thinkingLevelMap: CODEX_THINKING,
    compat: CODEX_COMPAT,
    inputLimits: CODEX_IMAGE_LIMITS,
    type: "chat",
  },
  {
    id: "gpt-6.2-sol",
    name: "GPT-6.2 Sol",
    api: "openai-codex-responses",
    provider: "openai-codex",
    baseUrl: "https://chatgpt.com/backend-api",
    reasoning: true,
    input: ["text", "image"],
    cost: {
      input: 2,
      output: 10,
      cacheRead: 0.1,
      cacheWrite: 2.5,
      tiers: [{ inputTokensAbove: 272_000, input: 4, output: 15, cacheRead: 0.2, cacheWrite: 5 }],
    },
    contextWindow: 500_000,
    maxTokens: 128_000,
    thinkingLevelMap: CODEX_THINKING,
    compat: CODEX_COMPAT,
    inputLimits: CODEX_IMAGE_LIMITS,
    type: "chat",
  },
  {
    id: "claude-fable-5-2",
    name: "Claude Fable 5.2",
    api: "anthropic-messages",
    provider: "anthropic",
    baseUrl: "https://api.anthropic.com",
    reasoning: true,
    input: ["text", "image"],
    cost: { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    thinkingLevelMap: { off: null, xhigh: "xhigh", max: "max" },
    compat: {
      forceAdaptiveThinking: true,
      supportsMidConvoEffort: true,
      supportsMidConvoSystemMessages: true,
      supportsMidConvoToolChanges: true,
      supportsStrictTools: true,
    },
    promptCache: { short: 300, long: 3600 },
    inputLimits: {
      maxRequestBytes: 33_554_432,
      images: {
        maxPerRequest: 600,
        resize: { maxWidth: 2000, maxHeight: 2000, maxBytes: 4_718_592, jpegQuality: 80 },
      },
    },
    type: "chat",
  },
];

/** The provider and id of each added model, for checks and reports. */
export const KOALA_CATALOG_ADDITION_IDS: ReadonlyArray<{ provider: string; id: string }> =
  KOALA_CATALOG_ADDITIONS.map(({ provider, id }) => ({ provider, id }));

/** Whether the model lets its provider answer with another model, out of Koala Gateway's sight. */
function hasProviderFallback(model: Model<Api>): boolean {
  const compat = model.compat as { allowedFallbackModels?: unknown } | undefined;
  return compat?.allowedFallbackModels !== undefined;
}

/**
 * Koala fork, unione 20/11/2026: phase 1 forbids a silent fallback. pi-ai sends Anthropic's
 * `allowedFallbackModels` as the request's `fallbacks`, so Anthropic's server may answer with
 * another model that Koala Gateway never admitted. The bundled catalog gives it to
 * claude-fable-5; this drops it from every model of every provider, today's and future ones.
 */
export function dropProviderFallbacks(models: MutableModels): void {
  for (const provider of models.getProviders?.() ?? []) {
    const listed = provider.getModels();
    if (!listed.some(hasProviderFallback)) continue;
    const entries = listed.map((model) => {
      if (!hasProviderFallback(model)) return model;
      const { allowedFallbackModels: _dropped, ...compat } = model.compat as Record<
        string,
        unknown
      >;
      return { ...model, compat } as Model<Api>;
    });
    models.setProvider({ ...provider, getModels: () => entries });
  }
}

/** Add the models above to their providers, unless the bundled catalog already lists them. */
export function addKoalaCatalogModels(models: MutableModels): void {
  const providers = new Set(KOALA_CATALOG_ADDITIONS.map((model) => model.provider));
  for (const providerId of providers) {
    const provider = models.getProvider?.(providerId);
    if (!provider) continue;
    const listed = provider.getModels();
    const present = new Set(listed.map((model) => model.id));
    const missing = KOALA_CATALOG_ADDITIONS.filter(
      (model) => model.provider === providerId && !present.has(model.id),
    ).map((model) => structuredClone(model));
    if (!missing.length) continue;
    const entries = [...listed, ...missing];
    models.setProvider({ ...provider, getModels: () => entries });
  }
}
