import type {
  Api,
  Model,
  ModelCost,
  ModelInputLimits,
  ModelPromptCache,
  ThinkingLevelMap,
} from "@earendil-works/pi-ai";
import { trimEndChars, usableModelId } from "@secondfire/contracts";
import { z } from "zod";

export const DYNAMIC_CATALOG_PROVIDERS = ["anthropic", "xai"] as const;
export type DynamicCatalogProvider = (typeof DYNAMIC_CATALOG_PROVIDERS)[number];

export const DYNAMIC_PROVIDER_TAR_PATHS: Record<DynamicCatalogProvider, string> = {
  anthropic: "package/dist/providers/data/anthropic.json",
  xai: "package/dist/providers/data/xai.json",
};

export interface InstalledProviderAnchor {
  provider: DynamicCatalogProvider;
  api: "anthropic-messages" | "openai-responses";
  baseUrl: string;
}

export function isDynamicCatalogProvider(provider: string): provider is DynamicCatalogProvider {
  return provider === "anthropic" || provider === "xai";
}

// Ids are ASCII so that no lookalike letter can pass for a known model.
const modelIdSchema = z
  .string()
  .max(160)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/, "Invalid model id")
  .refine((value) => usableModelId(value) === value, "Invalid model id");

// Names may use any script, without control, bidirectional or invisible characters.
const modelNameSchema = z
  .string()
  .max(120)
  .regex(/^[\p{L}\p{M}\p{N}\p{P}\p{S} ]+$/u, "Invalid model name")
  .refine(
    (value) => !/[\p{Default_Ignorable_Code_Point}\u2800]/u.test(value) && value.trim().length > 0,
    "Invalid model name",
  );

const positiveIntSchema = (max: number) => z.number().int().positive().max(max);
const costRateSchema = z.number().finite().min(0).max(1_000_000);

const costTierSchema = z.strictObject({
  inputTokensAbove: positiveIntSchema(100_000_000),
  input: costRateSchema,
  output: costRateSchema,
  cacheRead: costRateSchema,
  cacheWrite: costRateSchema,
});

const costSchema = z
  .strictObject({
    input: costRateSchema,
    output: costRateSchema,
    cacheRead: costRateSchema,
    cacheWrite: costRateSchema,
    tiers: z.array(costTierSchema).max(10).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.tiers) return;
    let previous = 0;
    for (const tier of value.tiers) {
      if (tier.inputTokensAbove <= previous) {
        ctx.addIssue({
          code: "custom",
          message: "Cost tiers must have strictly increasing thresholds",
        });
        return;
      }
      previous = tier.inputTokensAbove;
    }
  });

const inputModalitiesSchema = z
  .array(z.enum(["text", "image"]))
  .min(1)
  .max(2)
  .refine(
    (items) => new Set(items).size === items.length && items.includes("text"),
    "Input modalities must be unique and include text",
  );

const anthropicEffortSchema = z.enum(["low", "medium", "high", "xhigh", "max"]).nullable();
const anthropicThinkingLevelMapSchema = z.strictObject({
  off: z.null().optional(),
  minimal: z.null().optional(),
  low: anthropicEffortSchema.optional(),
  medium: anthropicEffortSchema.optional(),
  high: anthropicEffortSchema.optional(),
  xhigh: anthropicEffortSchema.optional(),
  max: anthropicEffortSchema.optional(),
});

const xaiEffortSchema = z
  .enum(["none", "minimal", "low", "medium", "high", "xhigh", "max"])
  .nullable();
const xaiThinkingLevelMapSchema = z.strictObject({
  off: z.enum(["none"]).nullable().optional(),
  minimal: xaiEffortSchema.optional(),
  low: xaiEffortSchema.optional(),
  medium: xaiEffortSchema.optional(),
  high: xaiEffortSchema.optional(),
  xhigh: xaiEffortSchema.optional(),
  max: xaiEffortSchema.optional(),
});

// Closed compat schemas: allow only known capability flags supported by Pi 1.11.0.
// Explicitly omit routing, headers, and session affinity overrides.
const anthropicCompatSchema = z.strictObject({
  // Tolerated within these bounds but never copied to the card: without it a refusal reaches the
  // person as the provider wrote it, instead of another model answering in this one's place.
  allowedFallbackModels: z
    .array(
      z.strictObject({ provider: z.literal("anthropic"), model: modelIdSchema, cost: costSchema }),
    )
    .max(10)
    .optional(),
  forceAdaptiveThinking: z.boolean().optional(),
  supportsTemperature: z.boolean().optional(),
  supportsMidConvoEffort: z.boolean().optional(),
  supportsMidConvoSystemMessages: z.boolean().optional(),
  supportsMidConvoToolChanges: z.boolean().optional(),
  supportsStrictTools: z.boolean().optional(),
  supportsEagerToolInputStreaming: z.boolean().optional(),
  supportsLongCacheRetention: z.boolean().optional(),
  supportsCacheControlOnTools: z.boolean().optional(),
  allowEmptySignature: z.boolean().optional(),
  supportsMessageThreads: z.boolean().optional(),
});

const xaiCompatSchema = z.strictObject({
  supportsDeveloperRole: z.boolean().optional(),
  supportsMidConvoSystemMessages: z.boolean().optional(),
  supportsLongCacheRetention: z.boolean().optional(),
  supportsStrictMode: z.boolean().optional(),
  supportsOpenAIGrammarTools: z.boolean().optional(),
  supportsAdditionalTools: z.boolean().optional(),
  supportsToolSearch: z.boolean().optional(),
  supportsExplicitPromptCacheMode: z.boolean().optional(),
  supportsMidConvoEffort: z.boolean().optional(),
  supportsMaxOutputTokens: z.boolean().optional(),
});

const promptCacheSchema = z.strictObject({
  short: positiveIntSchema(86_400).optional(),
  long: positiveIntSchema(604_800).optional(),
});

const inputLimitsSchema = z.strictObject({
  maxRequestBytes: positiveIntSchema(512 * 1024 * 1024).optional(),
  images: z
    .strictObject({
      maxPerMessage: positiveIntSchema(10_000).optional(),
      maxPerRequest: positiveIntSchema(10_000).optional(),
      resize: z
        .strictObject({
          maxWidth: positiveIntSchema(32_768).optional(),
          maxHeight: positiveIntSchema(32_768).optional(),
          maxBytes: positiveIntSchema(128 * 1024 * 1024).optional(),
          jpegQuality: z.number().int().min(1).max(100).optional(),
        })
        .optional(),
    })
    .optional(),
});

const anthropicCardSchema = z
  .strictObject({
    type: z.literal("chat"),
    id: modelIdSchema,
    name: modelNameSchema,
    provider: z.literal("anthropic"),
    api: z.literal("anthropic-messages"),
    baseUrl: z.string().min(1).max(512),
    reasoning: z.boolean(),
    input: inputModalitiesSchema,
    cost: costSchema,
    contextWindow: positiveIntSchema(100_000_000),
    maxTokens: positiveIntSchema(10_000_000),
    thinkingLevelMap: anthropicThinkingLevelMapSchema.optional(),
    compat: anthropicCompatSchema.optional(),
    promptCache: promptCacheSchema.optional(),
    inputLimits: inputLimitsSchema.optional(),
  })
  .refine((card) => card.maxTokens <= card.contextWindow, "maxTokens exceeds contextWindow");

const xaiCardSchema = z
  .strictObject({
    type: z.literal("chat"),
    id: modelIdSchema,
    name: modelNameSchema,
    provider: z.literal("xai"),
    api: z.literal("openai-responses"),
    baseUrl: z.string().min(1).max(512),
    reasoning: z.boolean(),
    input: inputModalitiesSchema,
    cost: costSchema,
    contextWindow: positiveIntSchema(100_000_000),
    maxTokens: positiveIntSchema(10_000_000),
    thinkingLevelMap: xaiThinkingLevelMapSchema.optional(),
    compat: xaiCompatSchema.optional(),
    inputLimits: inputLimitsSchema.optional(),
  })
  .refine((card) => card.maxTokens <= card.contextWindow, "maxTokens exceeds contextWindow");

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeUrl(url: string): string {
  return trimEndChars(url.trim(), "/");
}

function cloneCost(cost: z.infer<typeof costSchema>): ModelCost {
  const result: ModelCost = {
    input: cost.input,
    output: cost.output,
    cacheRead: cost.cacheRead,
    cacheWrite: cost.cacheWrite,
  };
  if (cost.tiers && cost.tiers.length > 0) {
    result.tiers = cost.tiers.map((tier) => ({
      inputTokensAbove: tier.inputTokensAbove,
      input: tier.input,
      output: tier.output,
      cacheRead: tier.cacheRead,
      cacheWrite: tier.cacheWrite,
    }));
  }
  return result;
}

function cloneThinkingLevelMap(map: ThinkingLevelMap | undefined): ThinkingLevelMap | undefined {
  if (!map) return undefined;
  const result: ThinkingLevelMap = {};
  for (const key of ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const) {
    if (Object.hasOwn(map, key) && map[key] !== undefined) {
      result[key] = map[key];
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function cloneInputLimits(
  limits: z.infer<typeof inputLimitsSchema> | undefined,
): ModelInputLimits | undefined {
  if (!limits) return undefined;
  const result: ModelInputLimits = {};
  if (limits.maxRequestBytes !== undefined) {
    result.maxRequestBytes = limits.maxRequestBytes;
  }
  if (limits.images) {
    const images: NonNullable<ModelInputLimits["images"]> = {};
    if (limits.images.maxPerMessage !== undefined) {
      images.maxPerMessage = limits.images.maxPerMessage;
    }
    if (limits.images.maxPerRequest !== undefined) {
      images.maxPerRequest = limits.images.maxPerRequest;
    }
    if (limits.images.resize) {
      const resize: NonNullable<NonNullable<ModelInputLimits["images"]>["resize"]> = {};
      if (limits.images.resize.maxWidth !== undefined)
        resize.maxWidth = limits.images.resize.maxWidth;
      if (limits.images.resize.maxHeight !== undefined)
        resize.maxHeight = limits.images.resize.maxHeight;
      if (limits.images.resize.maxBytes !== undefined)
        resize.maxBytes = limits.images.resize.maxBytes;
      if (limits.images.resize.jpegQuality !== undefined)
        resize.jpegQuality = limits.images.resize.jpegQuality;
      if (Object.keys(resize).length > 0) images.resize = resize;
    }
    if (Object.keys(images).length > 0) result.images = images;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function clonePromptCache(
  cache: z.infer<typeof promptCacheSchema> | undefined,
): ModelPromptCache | undefined {
  if (!cache) return undefined;
  const result: ModelPromptCache = {};
  if (cache.short !== undefined) result.short = cache.short;
  if (cache.long !== undefined) result.long = cache.long;
  return Object.keys(result).length > 0 ? result : undefined;
}

type BooleanFlags<T> = {
  [K in keyof T as Exclude<T[K], undefined> extends boolean ? K : never]?: boolean;
};

/** Copy only the capability switches; anything else the schema tolerated stays behind. */
function cloneCompat<T extends Record<string, unknown>>(
  compat: T | undefined,
): BooleanFlags<T> | undefined {
  if (!compat) return undefined;
  const result: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(compat)) {
    if (typeof value === "boolean") {
      result[key] = value;
    }
  }
  return Object.keys(result).length > 0 ? (result as BooleanFlags<T>) : undefined;
}

interface ParsedProviderCards {
  models: Model<Api>[];
  rejected: Array<{ key: string; reason: string }>;
}

/**
 * Validate a provider's JSON data file with a closed schema and construct each accepted
 * chat model card field by field. Host (`baseUrl`), protocol (`api`), and provider ID
 * always come from the installed provider anchor. Cards with unknown fields, foreign
 * hosts, headers, routing, or unknown requirements are discarded.
 */
export function parseProviderModelCards(
  rawJson: unknown,
  anchor: InstalledProviderAnchor,
): ParsedProviderCards {
  if (!isPlainRecord(rawJson)) {
    throw new Error(`Provider data for ${anchor.provider} is not a JSON object`);
  }
  const bucket = rawJson[anchor.api];
  if (!isPlainRecord(bucket)) {
    throw new Error(`Provider data for ${anchor.provider} is missing "${anchor.api}" bucket`);
  }
  const expectedBaseUrl = normalizeUrl(anchor.baseUrl);
  const models: Model<Api>[] = [];
  const rejected: Array<{ key: string; reason: string }> = [];
  const seenIds = new Set<string>();

  for (const [entryKey, rawCard] of Object.entries(bucket)) {
    if (isPlainRecord(rawCard) && (rawCard.type === "image" || rawCard.type === "classifier")) {
      continue;
    }
    if (anchor.provider === "anthropic") {
      const parsed = anthropicCardSchema.safeParse(rawCard);
      if (!parsed.success) {
        rejected.push({ key: entryKey, reason: parsed.error.issues[0]?.message ?? "Invalid card" });
        continue;
      }
      const data = parsed.data;
      if (entryKey !== `chat:${data.id}`) {
        rejected.push({ key: entryKey, reason: "Map key does not match chat:<id>" });
        continue;
      }
      if (normalizeUrl(data.baseUrl) !== expectedBaseUrl) {
        rejected.push({ key: entryKey, reason: "Card baseUrl does not match installed provider" });
        continue;
      }
      if (seenIds.has(data.id)) {
        rejected.push({ key: entryKey, reason: "Duplicate model id" });
        continue;
      }
      seenIds.add(data.id);
      const thinkingLevelMap = cloneThinkingLevelMap(data.thinkingLevelMap);
      const compat = cloneCompat(data.compat);
      const promptCache = clonePromptCache(data.promptCache);
      const inputLimits = cloneInputLimits(data.inputLimits);
      // Construct field by field; provider, api, and baseUrl come strictly from the installed anchor.
      const built: Model<"anthropic-messages"> = {
        id: data.id,
        name: data.name.trim(),
        api: anchor.api as "anthropic-messages",
        provider: anchor.provider,
        baseUrl: anchor.baseUrl,
        reasoning: data.reasoning,
        input: [...data.input],
        cost: cloneCost(data.cost),
        contextWindow: data.contextWindow,
        maxTokens: data.maxTokens,
        ...(thinkingLevelMap ? { thinkingLevelMap } : {}),
        ...(compat ? { compat } : {}),
        ...(promptCache ? { promptCache } : {}),
        ...(inputLimits ? { inputLimits } : {}),
      };
      models.push(built);
    } else {
      const parsed = xaiCardSchema.safeParse(rawCard);
      if (!parsed.success) {
        rejected.push({ key: entryKey, reason: parsed.error.issues[0]?.message ?? "Invalid card" });
        continue;
      }
      const data = parsed.data;
      if (entryKey !== `chat:${data.id}`) {
        rejected.push({ key: entryKey, reason: "Map key does not match chat:<id>" });
        continue;
      }
      if (normalizeUrl(data.baseUrl) !== expectedBaseUrl) {
        rejected.push({ key: entryKey, reason: "Card baseUrl does not match installed provider" });
        continue;
      }
      if (seenIds.has(data.id)) {
        rejected.push({ key: entryKey, reason: "Duplicate model id" });
        continue;
      }
      seenIds.add(data.id);
      const thinkingLevelMap = cloneThinkingLevelMap(data.thinkingLevelMap);
      const compat = cloneCompat(data.compat);
      const inputLimits = cloneInputLimits(data.inputLimits);
      // Construct field by field; provider, api, and baseUrl come strictly from the installed anchor.
      const built: Model<"openai-responses"> = {
        id: data.id,
        name: data.name.trim(),
        api: anchor.api as "openai-responses",
        provider: anchor.provider,
        baseUrl: anchor.baseUrl,
        reasoning: data.reasoning,
        input: [...data.input],
        cost: cloneCost(data.cost),
        contextWindow: data.contextWindow,
        maxTokens: data.maxTokens,
        ...(thinkingLevelMap ? { thinkingLevelMap } : {}),
        ...(compat ? { compat } : {}),
        ...(inputLimits ? { inputLimits } : {}),
      };
      models.push(built);
    }
  }

  return { models, rejected };
}
