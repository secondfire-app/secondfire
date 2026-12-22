import type { Api, Model, MutableModels } from "@earendil-works/pi-ai";

const ANTHROPIC_CLAUDE_5_6_MODELS = [
  {
    id: "claude-opus-5-6",
    baseId: "claude-opus-5-5",
    name: "Claude Opus 5.6",
    cost: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  },
  {
    id: "claude-sonnet-5-6",
    baseId: "claude-sonnet-5-5",
    name: "Claude Sonnet 5.6",
    cost: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  },
] as const;

/**
 * Registers Claude Opus 5.6 and Claude Sonnet 5.6 on Pi's Anthropic provider ahead of Pi's
 * static catalog, preferring Pi's native entries once it ships them. Both models use always-on
 * adaptive thinking, omit sampling parameters, and share 1M context / 128K output ceilings.
 *
 * Official docs:
 * - https://platform.claude.com/docs/en/models/overview
 * - https://platform.claude.com/docs/en/models/opus-5-6/migration-guide
 * - https://platform.claude.com/docs/en/models/sonnet-5-6/migration-guide
 */
export function applySecondfireClaude56Compatibility(models: MutableModels): void {
  const anthropic = models.getProvider?.("anthropic");
  if (!anthropic) return;
  const current = anthropic.getModels();
  const added: Model<Api>[] = [];

  for (const spec of ANTHROPIC_CLAUDE_5_6_MODELS) {
    if (current.some((model) => model.id === spec.id)) continue;
    const base = current.find((model) => model.id === spec.baseId);
    if (!base) continue;
    added.push({
      ...base,
      id: spec.id,
      name: spec.name,
      reasoning: true,
      contextWindow: 1_000_000,
      maxTokens: 128_000,
      thinkingLevelMap: {
        ...base.thinkingLevelMap,
        off: null,
        minimal: null,
        low: "low",
        medium: "medium",
        high: "high",
        xhigh: "xhigh",
        max: "max",
      },
      cost: { ...spec.cost },
      compat: {
        ...base.compat,
        forceAdaptiveThinking: true,
        supportsTemperature: false,
        supportsMidConvoEffort: true,
        supportsMidConvoSystemMessages: true,
        supportsMidConvoToolChanges: true,
        supportsStrictTools: true,
      },
    });
  }

  if (added.length === 0) return;
  models.setProvider({
    ...anthropic,
    getModels: () => [...current, ...added],
    getAllModels: () => [...(anthropic.getAllModels?.() ?? current), ...added],
  });
}
