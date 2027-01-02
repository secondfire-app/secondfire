import type { AdapterContext } from "@secondfire/adapter-kit";
import { MediaGenerationError } from "@secondfire/adapter-kit";
import {
  handwrittenImageRetirement,
  imageModelRetirement,
  knownOpenAIImageLabel,
  officialImageServer,
  openAIImageRetirement,
  retiredOpenAIImageModel,
} from "@secondfire/contracts";
import type * as Db from "@secondfire/db";
import type { ModelRoleTarget, PrismaClient } from "@secondfire/db";
import { updateModelRole } from "@secondfire/db";
import {
  imageModelRetirementError,
  imageModelRetirementNotice,
} from "@secondfire/i18n/secondfire-openai-image-retirement";
import { getLogger } from "@secondfire/logging";
import { describe, expect, it, vi } from "vitest";
import { createMediaGenerationProvider } from "../../../media/media-generation-factory.js";
import {
  mediaPromptSchema,
  UNKNOWN_MODEL_PRICES,
} from "../../../media/media-generation-provider.js";
import {
  MediaModelUnavailableError,
  mediaModelsView,
  setMediaModel,
} from "../../../media/media-model-choices.js";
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
import {
  OPENAI_IMAGE_HOLD_MICROS,
  RetiredOpenAIImageError,
} from "./secondfire-openai-image-guard.js";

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

async function expectNoOpenAIRequest(model: string, first: string, second: string, now?: number) {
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
        `${knownOpenAIImageLabel(model)} is no longer available. Choose ${knownOpenAIImageLabel(first)} or ${knownOpenAIImageLabel(second)}.`,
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
        "GPT Image 2 is no longer available. Choose GPT Image 2.6 Sunburst or GPT Image 2.6 Flare.",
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
    expect(JSON.parse(fetch.mock.calls[0]![1]?.body as string)).not.toHaveProperty("quality");
    expect(JSON.parse(fetch.mock.calls[1]![1]?.body as string)).not.toHaveProperty("size");
    expect(openAIImageRetirement("ft:gpt-image-1:lab")).toBeUndefined();
  });

  it("blocks OpenAI's regional hosts and OpenRouter's own address, not a lookalike", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(imageBody());
    for (const baseUrl of [
      "https://eu.api.openai.com/v1",
      "https://US.api.openai.com/v1",
      "https://openrouter.ai/api/v1",
      "https://www.openrouter.ai/api/v1",
    ]) {
      const provider = baseUrl.includes("openrouter")
        ? new OpenRouterMediaGenerationProvider({
            apiKey: "fake-key",
            imageModel: "openai/gpt-image-1",
            baseUrl,
            fetch,
          })
        : openai("gpt-image-1", fetch, baseUrl);
      await expect(provider.generateImage({ prompt: "draw" }, context)).rejects.toThrow(
        /Choose GPT Image/,
      );
    }
    expect(fetch).not.toHaveBeenCalled();
    await openai("gpt-image-1", fetch, "https://evil.api.openai.com/v1").generateImage(
      { prompt: "draw" },
      context,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(officialImageServer("https://gb.api.openai.com/v1")).toBe("openai");
    expect(officialImageServer("https://openai.azure.com/v1")).toBeUndefined();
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
    expect(provider.prices.imageMicros).toBe(OPENAI_IMAGE_HOLD_MICROS);
    expect(OPENAI_IMAGE_HOLD_MICROS).toBe(1_756 * 30 + 4_000 * 5);
    expect(mediaPromptSchema.safeParse({ prompt: "a".repeat(4000) }).success).toBe(true);
    expect(mediaPromptSchema.safeParse({ prompt: "a".repeat(4001) }).success).toBe(false);
    const images = [picture];
    // Same hold the billing path uses: the ceiling for the result and for each picture sent in.
    expect(provider.prices.imageMicros * (1 + images.length)).toBe(OPENAI_IMAGE_HOLD_MICROS * 2);
    const edited = await provider.generateImage({ prompt: "fix", images }, context);
    // 20 text tokens at $5, 500 picture tokens at $8, 1,756 output tokens at $30, per million.
    expect(edited.costMicros).toBe(20 * 5 + 500 * 8 + 1_756 * 30);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/images/edits");
    expect(JSON.parse(init?.body as string)).toMatchObject({
      model: "gpt-image-2.6-sunburst",
      prompt: "fix",
      n: 1,
      size: "1024x1024",
      quality: "high",
      images: [{ image_url: expect.stringMatching(/^data:image\/png;base64,/) }],
    });
  });

  it("offers the current models newest first and drops gpt-image-2 after shutdown", () => {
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
      expect(imageModelRetirementNotice(view.image.retirement)).toContain("GPT Image 2.6 Sunburst");
      expect(imageModelRetirementNotice(view.image.retirement)).not.toContain("gpt-image-2");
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
      expect(imageModelRetirementError(view.image.retirement)).toContain("GPT Image 2.6 Flare");
      expect(updateModelRole).not.toHaveBeenCalled();
      await expect(
        setMediaModel(db, target, "image", { credentialId: "key", modelId: "gpt-image-2" }),
      ).rejects.toBeInstanceOf(MediaModelUnavailableError);
      expect(updateModelRole).not.toHaveBeenCalled();
    } finally {
      vi.mocked(Date.now).mockRestore();
    }
  });

  it("warns a typed official address and leaves a compatible server alone", async () => {
    vi.mocked(updateModelRole).mockClear();
    const typed = handwrittenImageRetirement(
      " gpt-image-2-2026-04-21 ",
      "https://eu.api.openai.com/v1",
      BEFORE,
    );
    expect(typed).toEqual({
      modelId: "gpt-image-2-2026-04-21",
      replacementId: "gpt-image-2.6-sunburst",
      alternateId: "gpt-image-2.6-flare",
      retired: false,
    });
    expect(
      handwrittenImageRetirement("gpt-image-2", "https://images.example.test/v1", BEFORE),
    ).toBeUndefined();
    expect(handwrittenImageRetirement("gpt-image-2", undefined, BEFORE)).toBeUndefined();
    expect(imageModelRetirement("openai-compatible", "gpt-image-1.5")).toBeUndefined();
    const db = prisma([{ id: "server", provider: "openai-compatible", label: "Lab" }], {
      credentialId: "server",
      modelId: "gpt-image-1.5",
    });
    const view = await mediaModelsView(db, target);
    expect(view.image.selected).toEqual({ credentialId: "server", modelId: "gpt-image-1.5" });
    expect(view.image.retirement).toBeUndefined();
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
  it("uses the published 2.6 ceiling and the same published rates for 2.5", () => {
    const sunburst = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "openai/gpt-image-2.6-sunburst",
    });
    const older = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "openai/gpt-image-2.5-flare",
    });
    expect(sunburst.prices.imageMicros).toBe(OPENAI_IMAGE_HOLD_MICROS);
    expect(sunburst.pricesListed.image).toBe(true);
    expect(older.prices).toEqual(sunburst.prices);
    expect(older.pricesListed.image).toBe(true);
    const unknown = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "openai/gpt-image-9",
    });
    expect(unknown.pricesListed.image).toBe(false);
    expect(unknown.prices.imageMicros).toBe(UNKNOWN_MODEL_PRICES.imageMicros);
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
      "GPT Image 1 is no longer available. Choose GPT Image 2.5 Sunburst or GPT Image 2.5 Flare.",
    );
    expect(imageModelRetirement("openrouter", "openai/gpt-image-1")?.replacementId).toBe(
      "openai/gpt-image-2.5-sunburst",
    );
    expect(blocked).not.toHaveBeenCalled();

    const mini = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "openai/gpt-image-1-mini",
      fetch: blocked,
    });
    await expect(mini.generateImage({ prompt: "draw" }, context)).rejects.toThrow(
      "GPT Image 1 Mini is no longer available. Choose GPT Image 2.6 Sunburst or GPT Image 2.6 Flare.",
    );
    expect(imageModelRetirement("openrouter", "openai/gpt-image-1-mini")?.alternateId).toBe(
      "openai/gpt-image-2.6-flare",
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

describe("an unsaved image model stays where it was", () => {
  it("keeps gpt-image-2, warns, and does not switch by itself", async () => {
    vi.spyOn(Date, "now").mockReturnValue(BEFORE);
    vi.mocked(updateModelRole).mockClear();
    try {
      const db = prisma([{ id: "key", label: "Work" }], null);
      const view = await mediaModelsView(db, target);
      expect(view.image.selected).toEqual({ credentialId: "key", modelId: "gpt-image-2" });
      expect(view.image.retirement).toMatchObject({
        retired: false,
        replacementId: "gpt-image-2.6-sunburst",
      });
      expect(imageModelRetirementNotice(view.image.retirement)).toContain("Choose");
      expect(updateModelRole).not.toHaveBeenCalled();
    } finally {
      vi.mocked(Date.now).mockRestore();
    }
  });

  it("asks for a choice after the date instead of picking a newer model", async () => {
    vi.spyOn(Date, "now").mockReturnValue(SHUTDOWN);
    vi.mocked(updateModelRole).mockClear();
    try {
      const db = prisma([{ id: "key", label: "Work" }], null);
      const view = await mediaModelsView(db, target);
      expect(view.image.selected).toEqual({ credentialId: "key", modelId: "gpt-image-2" });
      expect(view.image.retirement).toMatchObject({ retired: true });
      expect(view.image.options.some((option) => option.modelId === "gpt-image-2.6-sunburst")).toBe(
        true,
      );
      await expect(
        setMediaModel(db, target, "image", { credentialId: "key", modelId: "gpt-image-2" }),
      ).rejects.toBeInstanceOf(MediaModelUnavailableError);
      expect(updateModelRole).not.toHaveBeenCalled();
    } finally {
      vi.mocked(Date.now).mockRestore();
    }
  });
});

describe("a refusal from OpenAI names the model to choose", () => {
  it("remaps a not-found answer only for a listed model on an official host", async () => {
    vi.spyOn(Date, "now").mockReturnValue(BEFORE);
    try {
      const missing = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(new Response("gone", { status: 404 }));
      await expect(
        openai("gpt-image-2", missing).generateImage({ prompt: "draw" }, context),
      ).rejects.toThrow(
        "GPT Image 2 is no longer available. Choose GPT Image 2.6 Sunburst or GPT Image 2.6 Flare.",
      );
      expect(missing).toHaveBeenCalledTimes(1);
      const badPrompt = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(new Response("no", { status: 400 }));
      await expect(
        openai("gpt-image-2", badPrompt).generateImage({ prompt: "draw" }, context),
      ).rejects.toBeInstanceOf(MediaGenerationError);
      const otherServer = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(new Response("gone", { status: 404 }));
      await expect(
        openai("gpt-image-2", otherServer, "https://images.example.test/v1").generateImage(
          { prompt: "draw" },
          context,
        ),
      ).rejects.toBeInstanceOf(MediaGenerationError);
    } finally {
      vi.mocked(Date.now).mockRestore();
    }
  });
});

describe("the operator hears about a retiring server model", () => {
  it("warns at startup for an official host and stays quiet for another server", () => {
    const warn = vi.spyOn(getLogger(), "warn").mockImplementation(() => undefined);
    try {
      createMediaGenerationProvider({
        MEDIA_GENERATION_PROVIDER: "openai",
        MEDIA_GENERATION_API_KEY: "fake-key",
        MEDIA_GENERATION_IMAGE_MODEL: "gpt-image-2",
        MEDIA_GENERATION_BASE_URL: "https://eu.api.openai.com/v1",
      });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("gpt-image-2.6-sunburst"));
      expect(String(warn.mock.calls[0]?.[0])).not.toContain("fake-key");
      warn.mockClear();
      createMediaGenerationProvider({
        MEDIA_GENERATION_PROVIDER: "openai",
        MEDIA_GENERATION_API_KEY: "fake-key",
        MEDIA_GENERATION_IMAGE_MODEL: "gpt-image-2",
        MEDIA_GENERATION_BASE_URL: "https://images.example.test/v1",
      });
      expect(warn).not.toHaveBeenCalled();
      createMediaGenerationProvider({
        MEDIA_GENERATION_PROVIDER: "openrouter",
        MEDIA_GENERATION_API_KEY: "fake-key",
        MEDIA_GENERATION_IMAGE_MODEL: "openai/gpt-image-1-mini",
      });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("openai/gpt-image-2.6-flare"));
      warn.mockClear();
      createMediaGenerationProvider({
        MEDIA_GENERATION_PROVIDER: "openai",
        MEDIA_GENERATION_API_KEY: "fake-key",
        MEDIA_GENERATION_IMAGE_MODEL: "gpt-image-2.6-sunburst",
      });
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

describe("OpenRouter drops a retired image id from its choices", () => {
  it("keeps current ids and removes shutdown ids after the date", async () => {
    clearOpenRouterMediaModelsForTest();
    const entry = (id: string, name: string) => ({
      id,
      name,
      architecture: { input_modalities: ["text"], output_modalities: ["image"] },
    });
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      json({
        data: [
          entry("openai/gpt-image-1", "OpenAI: GPT Image 1"),
          entry("openai/gpt-image-2", "OpenAI: GPT Image 2"),
          entry("openai/gpt-image-2.5-sunburst", "OpenAI: GPT Image 2.5 Sunburst"),
          entry("openai/gpt-image-2.6-sunburst", "OpenAI: GPT Image 2.6 Sunburst"),
          entry("google/gemini-2.5-flash-image", "Gemini"),
        ],
      }),
    );
    vi.spyOn(Date, "now").mockReturnValue(SHUTDOWN);
    try {
      expect((await openRouterMediaModels("images", fetch)).map((model) => model.id)).toEqual([
        "openai/gpt-image-2.5-sunburst",
        "openai/gpt-image-2.6-sunburst",
        "google/gemini-2.5-flash-image",
      ]);
    } finally {
      vi.mocked(Date.now).mockRestore();
      clearOpenRouterMediaModelsForTest();
    }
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
