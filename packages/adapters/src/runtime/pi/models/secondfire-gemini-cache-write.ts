import type { Api, Model, MutableModels, Usage } from "@earendil-works/pi-ai";

// Gemini 4 implicit cache writes cost 1.25× the standard input rate from this instant.
// Midnight UTC is our choice: the Google pages name the day and not a timezone.
// If the charge starts at midnight Pacific time, writes are 25% high for eight hours.
// Storage stays free, and Gemini 3 and earlier are unchanged.
// https://aistudio.google.com/docs/caching
// https://cloud.google.com/vertex-ai/generative-ai/pricing
const GEMINI_4_CACHE_WRITE_AT = Date.UTC(2027, 0, 12);
const WRITE_MULTIPLE = 1.25;
// Caching stays off below this prompt. The trailing window stays at the ordinary input rate.
// That window is taken from the Gemini API guide.
const CACHE_FLOOR = 4_096;
const STANDARD_TAIL = 2_050;
// Vertex prices a write only for Hydrogen and later. Carbon and Argon are N/A there.
const GOOGLE = new Set([
  "gemini-4-argon",
  "gemini-4-carbon",
  "gemini-4-hydrogen",
  "gemini-4-neon",
  "gemini-helium",
]);
const VERTEX = new Set(["gemini-4-hydrogen", "gemini-4-neon", "gemini-helium"]);
const PROVIDERS = ["google", "google-vertex"] as const;

type Rates = Pick<Model<Api>["cost"], "input" | "output" | "cacheRead" | "cacheWrite">;

function billed(provider: string | undefined, id: string | undefined) {
  if (id === undefined) return false;
  if (provider === "google") return GOOGLE.has(id);
  if (provider === "google-vertex") return VERTEX.has(id);
  return false;
}

function gemini4Chat(provider: string, model: { id: string; type?: string }) {
  return (model.type === undefined || model.type === "chat") && billed(provider, model.id);
}

function directGemini4(model: { id?: string; provider?: string }) {
  return billed(model.provider, model.id);
}

/** The write price is 1.25× this card's own input price, including each tier. */
function writeRate(cost: Model<Api>["cost"]): Model<Api>["cost"] {
  const write = (input: number) => input * WRITE_MULTIPLE;
  return {
    ...cost,
    cacheWrite: write(cost.input),
    ...(cost.tiers
      ? { tiers: cost.tiers.map((tier) => ({ ...tier, cacheWrite: write(tier.input) })) }
      : {}),
  };
}

/** Listed card until January 12, then the same card with cache writes at 1.25× input. */
function gemini4CacheWriteCost(cost: Model<Api>["cost"]): Model<Api>["cost"] {
  if (Date.now() < GEMINI_4_CACHE_WRITE_AT) return cost;
  return writeRate(cost);
}

function withCacheWriteRate(model: Model<Api>): Model<Api> {
  const listed = model.cost;
  return {
    ...model,
    get cost() {
      return gemini4CacheWriteCost(listed);
    },
  };
}

/** Publish the write rate on the Google and Vertex cards after every other catalog copy. */
export function applyGemini4CacheWriteRates(models: MutableModels) {
  for (const id of PROVIDERS) {
    const provider = models.getProvider?.(id);
    if (!provider) continue;
    const current = provider.getModels();
    if (!current.some((model) => gemini4Chat(id, model))) continue;
    const cards = current.map((model) =>
      gemini4Chat(id, model) ? withCacheWriteRate(model) : model,
    );
    const byId = new Map(cards.map((model) => [model.id, model]));
    const all = provider.getAllModels?.() ?? current;
    models.setProvider({
      ...provider,
      getModels: () => cards,
      getAllModels: () =>
        all.map((model) => {
          if (model.type !== undefined && model.type !== "chat") return model;
          return byId.get(model.id) ?? model;
        }),
    });
  }
}

function counted(value: number | undefined): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function priceCall(cost: Model<Api>["cost"], usage: Usage): Usage["cost"] {
  const prompt = usage.input + usage.cacheRead + usage.cacheWrite;
  let rates: Rates = cost;
  let matched = -1;
  for (const tier of cost.tiers ?? []) {
    if (prompt > tier.inputTokensAbove && tier.inputTokensAbove > matched) {
      rates = tier;
      matched = tier.inputTokensAbove;
    }
  }
  // Image tokens follow Pi: the base card's image price, and the rest of output at the tier.
  const imageRate = cost.imageOutput;
  const imageTokens =
    imageRate === undefined ? 0 : Math.min(usage.output, usage.imageOutput ?? usage.output);
  const input = (rates.input / 1_000_000) * usage.input;
  const output =
    (rates.output * (usage.output - imageTokens) + (imageRate ?? 0) * imageTokens) / 1_000_000;
  const cacheRead = (rates.cacheRead / 1_000_000) * usage.cacheRead;
  // Implicit Gemini writes are not Anthropic's 1-hour writes, so they stay at this rate.
  const cacheWrite = (rates.cacheWrite / 1_000_000) * usage.cacheWrite;
  return {
    input,
    output,
    cacheRead,
    cacheWrite,
    total: input + output + cacheRead + cacheWrite,
    totalFromProvider: false,
  };
}

/**
 * Move billed Gemini 4 tokens Pi left in the input bucket into one cache write, then price them once.
 * The write rate is 1.25× the input rate at this call, including a card copied before the boundary.
 * Google does not report the split. Reads stay reads. A prompt under 4,096 tokens is not written.
 * On a longer prompt the last 2,050 uncached tokens stay at the input rate.
 * That window is taken from the Gemini API guide.
 */
export function countGemini4CacheWrite(
  usage: Partial<Usage>,
  model: { id?: string; provider?: string; cost?: Model<Api>["cost"] },
): { usage: Partial<Usage>; tokens: number; cost: Model<Api>["cost"] } | undefined {
  if (!directGemini4(model) || !model.cost || Date.now() < GEMINI_4_CACHE_WRITE_AT)
    return undefined;
  if (!counted(usage.input) || !counted(usage.output) || !counted(usage.cacheRead))
    return undefined;
  // Pi already itemized a write. Moving the input again would bill those tokens twice.
  if (counted(usage.cacheWrite) && usage.cacheWrite > 0) return undefined;
  const prompt = usage.input + usage.cacheRead;
  const tokens = prompt >= CACHE_FLOOR ? Math.max(0, usage.input - STANDARD_TAIL) : 0;
  const cost = writeRate(model.cost);
  const priced: Usage = {
    input: usage.input - tokens,
    output: usage.output,
    cacheRead: usage.cacheRead,
    cacheWrite: tokens,
    ...(usage.cacheWrite1h !== undefined ? { cacheWrite1h: usage.cacheWrite1h } : {}),
    ...(usage.reasoning !== undefined ? { reasoning: usage.reasoning } : {}),
    ...(usage.imageOutput !== undefined ? { imageOutput: usage.imageOutput } : {}),
    totalTokens: usage.totalTokens ?? usage.input + usage.output + usage.cacheRead,
    cost: usage.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
  if (!usage.cost?.totalFromProvider) priced.cost = priceCall(cost, priced);
  return { usage: priced, tokens, cost };
}
