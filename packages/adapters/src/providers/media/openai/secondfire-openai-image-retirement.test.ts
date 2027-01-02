import type { AdapterContext } from "@secondfire/adapter-kit";
import type * as Db from "@secondfire/db";
import type { ModelRoleTarget, PrismaClient } from "@secondfire/db";
import { updateModelRole } from "@secondfire/db";
import {
  handwrittenImageRetirement,
  imageModelRetirement,
  openAIImageRetirement,
  retiredOpenAIImageModel,
} from "@secondfire/contracts";
import {
  imageModelRetirementError,
  imageModelRetirementNotice,
} from "@secondfire/i18n/secondfire-openai-image-retirement";
import { describe, expect, it, vi } from "vitest";
import {
  MediaModelUnavailableError,
  mediaModelsView,
  setMediaModel,
} from "../../../media/media-model-choices.js";
import { UNKNOWN_MODEL_PRICES } from "../../../media/media-generation-provider.js";
import { OPENAI_CODEX_IMAGE_MODELS } from "../openai-codex/openai-codex-media.js";
import { OpenRouterMediaGenerationProvider } from "../openrouter/openrouter-media.js";
import {
  clearOpenRouterMediaModelsForTest,
  openRouterMediaModels,
} from "../openrouter/openrouter-media-models.js";
import {
  OPENAI_IMAGE_MODELS,
  OpenAIMediaGenerationProvider,
  openAIImageModels,
} from "./openai-media.js";
import { RetiredOpenAIImageError } from "./secondfire-openai-image-guard.js";

vi.mock("@secondfire/db", async (importOriginal) => ({
  ...(await importOriginal<typeof Db>()),
  updateModelRole: vi.fn(),
}));

const context: AdapterContext = {
  spaceId: "space",
  userId: "owner",
  operationId: "op",
  traceId: "trace",
  signal: new AbortController().signal,
};
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
const BEFORE = Date.UTC(2027, 0, 2);
const SHUTDOWN = Date.UTC(2027, 1, 10);
const target: ModelRoleTarget = { userId: "owner", spaceId: "space", scope: "account" };
const picture = { bytes: new Uint8Array(PNG), mimeType: "image/png" as const };
const json = (value: unknown) => new Response(JSON.stringify(value));
const imageBody = (usage?: unknown) =>
  json({
    created: 1,
    data: [{ b64_json: Buffer.from(PNG).toString("base64") }],
    ...(usage ? { usage } : {}),
  });

function openai(model: string, fetch: typeof globalThis.fetch, baseUrl?: string) {
  return new OpenAIMediaGenerationProvider({
    apiKey: "fake-key",
    imageModel: model,
    ...(baseUrl ? { baseUrl } : {}),
    fetch,
  });
}

/** The saved row the settings screen already knows how to show. No model is rewritten here. */
function prisma(
  connections: Array<{ id: string; label: string; provider?: string }>,
  chosen: { credentialId: string; modelId: string } | null,
) {
  return {
    userModelCredential: {
      findMany: vi
        .fn()
        .mockResolvedValue(connections.map((row) => ({ provider: "openai", ...row }))),
    },
    userModelRoleChoice: {
      findMany: vi.fn(async ({ where }: { where: { role: string } }) =>
        chosen && where.role === "image"
          ? [{ ...chosen, role: "image", position: 0, provider: "openai", thinkingLevel: null }]
          : [],
      ),
    },
  } as unknown as PrismaClient;
}

async function expectNoOpenAIRequest(
  model: string,
  first: string,
  second: string,
  now?: number,
) {
  const clock = now === undefined ? undefined : vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    for (const images of [undefined, [picture]]) {
      const fetch = vi.fn<typeof globalThis.fetch>();
      const provider = openai(model, fetch);
      const refused = provider.generateImage(
        { prompt: "draw", ...(images ? { images } : {}) },
        context,
      );
      await expect(refused).rejects.toBeInstanceOf(RetiredOpenAIImageError);
      await expect(refused).rejects.toThrow(
        `${model} is no longer available. Choose ${first} or ${second}.`,
      );
      expect(fetch).not.toHaveBeenCalled();
    }
  } finally {
    clock?.mockRestore();
  }
}

describe("retired OpenAI image models", () => {
  it.each([
    ["gpt-image-1", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare"],
    ["gpt-image-1-mini", "gpt-image-2.6-sunburst", "gpt-image-2.6-flare"],
    ["gpt-image-1.5", "gpt-image-2.6-sunburst", "gpt-image-2.6-flare"],
    ["gpt-image-1.5-2025-12-16", "gpt-image-2.6-sunburst", "gpt-image-2.6-flare"],
    ["chatgpt-image-latest", "gpt-image-2.6-sunburst", "gpt-image-2.6-flare"],
    ["dall-e-2", "gpt-image-2.6-sunburst", "gpt-image-2.6-flare"],
    ["dall-e-3", "gpt-image-2.6-sunburst", "gpt-image-2.6-flare"],
  ] as const)("sends nothing for %s, including an edit", async (model, first, second) => {
    await expectNoOpenAIRequest(model, first, second);
  });

  it("sends nothing for gpt-image-2 and its snapshot once February 10 has arrived", async () => {
    await expectNoOpenAIRequest(
      "gpt-image-2",
      "gpt-image-2.6-sunburst",
      "gpt-image-2.6-flare",
      SHUTDOWN,
    );
    await expectNoOpenAIRequest(
      "gpt-image-2-2026-04-21",
      "gpt-image-2.6-sunburst",
      "gpt-image-2.6-flare",
      SHUTDOWN,
    );
    const fetch = vi.fn<typeof globalThis.fetch>();
    vi.spyOn(Date, "now").mockReturnValue(SHUTDOWN);
    try {
      const provider = openai("gpt-image-2-2026-04-21", fetch, "https://api.openai.com/v1");
      await expect(provider.generateImage({ prompt: "draw" }, context)).rejects.toThrow(
        "gpt-image-2-2026-04-21 is no longer available. Choose gpt-image-2.6-sunburst or gpt-image-2.6-flare.",
      );
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.mocked(Date.now).mockRestore();
    }
  });

  it("still asks OpenAI for gpt-image-2 the moment before it shuts down", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
    vi.spyOn(Date, "now").mockReturnValue(SHUTDOWN - 1);
    try {
      const provider = openai("gpt-image-2", fetch);
      expect(await provider.generateImage({ prompt: "draw" }, context)).toMatchObject({
        mimeType: "image/png",
      });
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(JSON.parse(fetch.mock.calls[0]![1]?.body as string).model).toBe("gpt-image-2");
    } finally {
      vi.mocked(Date.now).mockRestore();
    }
  });

  it("still asks a server that is not OpenAI, and leaves an unlisted id alone", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(imageBody())
      .mockResolvedValueOnce(imageBody());
    await openai("gpt-image-1", fetch, "https://images.example.test/v1").generateImage(
      { prompt: "draw" },
      context,
    );
    await openai("ft:gpt-image-1:lab", fetch).generateImage({ prompt: "draw" }, context);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0]![0]).toBe("https://images.example.test/v1/images/generations");
    expect(fetch.mock.calls[1]![0]).toBe("https://api.openai.com/v1/images/generations");
    expect(openAIImageRetirement("ft:gpt-image-1:lab")).toBeUndefined();
  });
});

describe("image spend and edits", () => {
  it("holds the published ceiling and prices an edit from the simulated usage", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(
      imageBody({
        input_tokens: 520,
        input_tokens_details: { image_tokens: 500 },
        output_tokens: 1_756,
      }),
    );
    const provider = openai("gpt-image-2.6-sunburst", fetch);
    expect(provider.pricesListed.image).toBe(true);
    expect(provider.prices.imageMicros).toBe(211_000);
    const images = [picture];
    // Same hold the billing path uses: the ceiling for the result and for each picture sent in.
    expect(provider.prices.imageMicros * (1 + images.length)).toBe(422_000);
    const edited = await provider.generateImage({ prompt: "fix", images }, context);
    // 20 text tokens at $5, 500 picture tokens at $8, 1,756 output tokens at $30, per million.
    expect(edited.costMicros).toBe(20 * 5 + 500 * 8 + 1_756 * 30);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/images/edits");
    expect(JSON.parse(init?.body as string)).toMatchObject({
      model: "gpt-image-2.6-sunburst",
      prompt: "fix",
      n: 1,
      images: [{ image_url: expect.stringMatching(/^data:image\/png;base64,/) }],
    });
  });

  it("offers the current models, with Sunburst as the default, and drops gpt-image-2 after shutdown", () => {
    expect(OPENAI_IMAGE_MODELS[0]).toEqual({
      id: "gpt-image-2.6-sunburst",
      label: "GPT Image 2.6 Sunburst",
    });
    expect(openAIImageModels(BEFORE).map((model) => model.id)).toEqual([
      "gpt-image-2.6-sunburst",
      "gpt-image-2.6-flare",
      "gpt-image-2.5-sunburst",
      "gpt-image-2.5-flare",
      "gpt-image-2",
    ]);
    expect(openAIImageModels(SHUTDOWN).map((model) => model.id)).not.toContain("gpt-image-2");
    expect(retiredOpenAIImageModel("gpt-image-2", BEFORE)).toBeUndefined();
    expect(retiredOpenAIImageModel("gpt-image-2", SHUTDOWN)?.replacements).toEqual([
      "gpt-image-2.6-sunburst",
      "gpt-image-2.6-flare",
    ]);
  });
});

describe("a saved image model asks before it changes", () => {
  it("warns for gpt-image-2 and changes only when the substitute is saved", async () => {
    vi.spyOn(Date, "now").mockReturnValue(BEFORE);
    vi.mocked(updateModelRole).mockClear();
    try {
      const db = prisma([{ id: "key", label: "Work" }], {
        credentialId: "key",
        modelId: "gpt-image-2",
      });
      const view = await mediaModelsView(db, target);
      expect(view.image.selected).toEqual({ credentialId: "key", modelId: "gpt-image-2" });
      expect(view.image.retirement).toEqual({
        modelId: "gpt-image-2",
        replacementId: "gpt-image-2.6-sunburst",
        alternateId: "gpt-image-2.6-flare",
        retired: false,
      });
      expect(updateModelRole).not.toHaveBeenCalled();
      expect(imageModelRetirementNotice(view.image.retirement)).toContain("gpt-image-2.6-sunburst");
      expect(imageModelRetirementError(view.image.retirement)).toBeUndefined();
      await setMediaModel(db, target, "image", {
        credentialId: "key",
        modelId: "gpt-image-2",
      });
      await setMediaModel(db, target, "image", {
        credentialId: "key",
        modelId: "gpt-image-2.6-sunburst",
      });
      expect(updateModelRole).toHaveBeenLastCalledWith(db, target, "image", {
        primary: {
          provider: "openai",
          modelId: "gpt-image-2.6-sunburst",
          credentialId: "key",
        },
        backups: [],
      });
    } finally {
      vi.mocked(Date.now).mockRestore();
    }
  });

  it("keeps gpt-image-2 selected after shutdown and will not save it again", async () => {
    vi.spyOn(Date, "now").mockReturnValue(SHUTDOWN);
    vi.mocked(updateModelRole).mockClear();
    try {
      const db = prisma([{ id: "key", label: "Work" }], {
        credentialId: "key",
        modelId: "gpt-image-2",
      });
      const view = await mediaModelsView(db, target);
      expect(view.image.selected).toEqual({ credentialId: "key", modelId: "gpt-image-2" });
      expect(view.image.options[0]).toMatchObject({
        modelId: "gpt-image-2",
        label: "GPT Image 2",
      });
      expect(view.image.retirement).toMatchObject({ retired: true });
      expect(imageModelRetirementError(view.image.retirement)).toContain("gpt-image-2.6-flare");
      expect(updateModelRole).not.toHaveBeenCalled();
      await expect(
        setMediaModel(db, target, "image", { credentialId: "key", modelId: "gpt-image-2" }),
      ).rejects.toBeInstanceOf(MediaModelUnavailableError);
      expect(updateModelRole).not.toHaveBeenCalled();
    } finally {
      vi.mocked(Date.now).mockRestore();
    }
  });

  it("warns for a model id typed on a compatible server and still lets that save through", async () => {
    vi.mocked(updateModelRole).mockClear();
    const typed = handwrittenImageRetirement(" gpt-image-2-2026-04-21 ", BEFORE);
    expect(typed).toEqual({
      modelId: "gpt-image-2-2026-04-21",
      replacementId: "gpt-image-2.6-sunburst",
      alternateId: "gpt-image-2.6-flare",
      retired: false,
    });
    expect(handwrittenImageRetirement("  ")).toBeUndefined();
    expect(imageModelRetirement("openai-compatible", "gpt-image-1.5")).toBeUndefined();
    const db = prisma([{ id: "server", provider: "openai-compatible", label: "Lab" }], {
      credentialId: "server",
      modelId: "gpt-image-1.5",
    });
    const view = await mediaModelsView(db, target);
    expect(view.image.selected).toEqual({ credentialId: "server", modelId: "gpt-image-1.5" });
    expect(view.image.retirement).toEqual({
      modelId: "gpt-image-1.5",
      replacementId: "gpt-image-2.6-sunburst",
      alternateId: "gpt-image-2.6-flare",
      retired: true,
    });
    expect(updateModelRole).not.toHaveBeenCalled();
    await setMediaModel(db, target, "image", {
      credentialId: "server",
      modelId: "gpt-image-2.6-sunburst",
    });
    expect(updateModelRole).toHaveBeenCalledWith(db, target, "image", {
      primary: {
        provider: "openai-compatible",
        modelId: "gpt-image-2.6-sunburst",
        credentialId: "server",
      },
      backups: [],
    });
  });
});

describe("OpenRouter image prices", () => {
  it("uses the published 2.6 ceiling and does not invent a 2.5 price", () => {
    const sunburst = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "openai/gpt-image-2.6-sunburst",
    });
    const flare = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "openai/gpt-image-2.6-flare",
    });
    const unpriced = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "openai/gpt-image-2.5-sunburst",
    });
    expect(sunburst.prices.imageMicros).toBe(211_000);
    expect(sunburst.pricesListed.image).toBe(true);
    expect(flare.prices).toEqual(sunburst.prices);
    expect(unpriced.pricesListed.image).toBe(false);
    expect(unpriced.prices.imageMicros).toBe(UNKNOWN_MODEL_PRICES.imageMicros);
  });

  it("sends nothing for a retired openai/ id, and still asks a custom server", async () => {
    const blocked = vi.fn<typeof globalThis.fetch>();
    const provider = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "openai/gpt-image-1",
      fetch: blocked,
    });
    await expect(
      provider.generateImage({ prompt: "fix", images: [picture] }, context),
    ).rejects.toThrow(
      "openai/gpt-image-1 is no longer available. Choose gpt-image-2.5-sunburst or gpt-image-2.5-flare.",
    );
    expect(blocked).not.toHaveBeenCalled();

    const mini = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "openai/gpt-image-1-mini",
      fetch: blocked,
    });
    await expect(mini.generateImage({ prompt: "draw" }, context)).rejects.toThrow(
      "openai/gpt-image-1-mini is no longer available. Choose openai/gpt-image-2.6-sunburst or openai/gpt-image-2.6-flare.",
    );
    expect(blocked).not.toHaveBeenCalled();

    const custom = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
    await new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "openai/gpt-image-1",
      baseUrl: "https://images.example.test/v1",
      fetch: custom,
    }).generateImage({ prompt: "draw" }, context);
    expect(custom).toHaveBeenCalledTimes(1);
    expect(custom.mock.calls[0]![0]).toBe("https://images.example.test/v1/images");
  });
});

describe("paths this change leaves alone", () => {
  it("keeps the ChatGPT subscription image model", () => {
    expect(OPENAI_CODEX_IMAGE_MODELS.map((model) => model.id)).toEqual(["gpt-6.3-astra"]);
  });

  it("reads the video catalog after the image proofs", async () => {
    clearOpenRouterMediaModelsForTest();
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(
      json({
        data: [
          { id: "lab/clip", name: "Lab Clip", supported_durations: [4, 8] },
          { id: "lab/long", name: "Lab Long", supported_durations: [8] },
        ],
      }),
    );
    try {
      expect(await openRouterMediaModels("video", fetch)).toEqual([
        { id: "lab/clip", label: "Lab Clip", durations: [4, 8] },
      ]);
      expect(fetch.mock.calls[0]![0]).toBe("https://openrouter.ai/api/v1/videos/models");
    } finally {
      clearOpenRouterMediaModelsForTest();
    }
  });
});
