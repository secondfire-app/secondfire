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
  FakeMediaGenerationProvider,
  mediaPromptSchema,
  UNKNOWN_MODEL_PRICES,
} from "../../../media/media-generation-provider.js";
import { generateMediaFromTool } from "../../../media/media-generation-tools.js";
import {
  MediaModelUnavailableError,
  mediaModelsView,
  setMediaModel,
} from "../../../media/media-model-choices.js";
import { computerTools } from "../../../tools/builtin-computer.tool-definition.js";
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
  heldImageMicros,
  OPENAI_IMAGE_HOLD_MICROS,
  OPENAI_IMAGE_INPUT_MICROS,
  OPENAI_IMAGE_UNPINNED_MICROS,
  openAIImageHoldMicros,
  openAIImageOutputTokens,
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

/** A PNG header the dimension reader accepts: signature, IHDR, then an IDAT chunk. */
function png(width: number, height: number) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      Buffer.from([0, 0, 0, 13]),
      Buffer.from("IHDR"),
      ihdr,
      Buffer.alloc(4),
      Buffer.alloc(4),
      Buffer.from("IDAT"),
    ]),
  );
}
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
  connections: Array<{ id: string; label: string; provider?: string; createdAt?: Date }>,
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
    // The output ceiling stays the model's row. Each picture sent in adds its own quota.
    expect(provider.prices.inputImageMicros).toBe(OPENAI_IMAGE_INPUT_MICROS);
    expect(heldImageMicros(provider.prices, images.length)).toBe(
      OPENAI_IMAGE_HOLD_MICROS + OPENAI_IMAGE_INPUT_MICROS,
    );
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

  it("starts a connection created on 10 February on 2.6 Sunburst and leaves an older one", async () => {
    vi.spyOn(Date, "now").mockReturnValue(SHUTDOWN);
    vi.mocked(updateModelRole).mockClear();
    try {
      const fresh = await mediaModelsView(
        prisma([{ id: "key", label: "New", createdAt: new Date(SHUTDOWN) }], null),
        target,
      );
      expect(fresh.image.selected).toEqual({
        credentialId: "key",
        modelId: "gpt-image-2.6-sunburst",
      });
      expect(fresh.image.retirement).toBeUndefined();
      expect(updateModelRole).not.toHaveBeenCalled();
      const older = await mediaModelsView(
        prisma([{ id: "key", label: "Old", createdAt: new Date(SHUTDOWN - 1) }], null),
        target,
      );
      expect(older.image.selected).toEqual({ credentialId: "key", modelId: "gpt-image-2" });
      expect(older.image.retirement).toMatchObject({ retired: true });
      const saved = await mediaModelsView(
        prisma([{ id: "key", label: "New", createdAt: new Date(SHUTDOWN) }], {
          credentialId: "key",
          modelId: "gpt-image-2.5-flare",
        }),
        target,
      );
      expect(saved.image.selected).toEqual({
        credentialId: "key",
        modelId: "gpt-image-2.5-flare",
      });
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

const IMAGE_ROWS = [
  ["gpt-image-2", "medium", 1_756],
  ["gpt-image-2-2026-04-21", "medium", 1_756],
  ["gpt-image-2.5-sunburst", "high", 1_756],
  ["gpt-image-2.5-flare", "high", 1_756],
  ["gpt-image-2.6-sunburst", "high", 1_756],
  ["gpt-image-2.6-flare", "high", 1_756],
] as const;

describe("each current image model is held from its own row", () => {
  it.each(IMAGE_ROWS)(
    "sends %s at %s and holds %i square output tokens",
    async (model, quality, tokens) => {
      const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
      const provider = openai(model, fetch);
      const published = openAIImageOutputTokens(model);
      expect(published).toEqual({ square: tokens, rectangular: 1_372, quality });
      expect(openAIImageHoldMicros(model)).toBe(tokens * 30 + 4_000 * 5);
      expect(provider.prices.imageMicros).toBe(tokens * 30 + 4_000 * 5);
      expect(provider.prices.inputImageMicros).toBe(OPENAI_IMAGE_INPUT_MICROS);
      expect(heldImageMicros(provider.prices, 2)).toBe(
        tokens * 30 + 4_000 * 5 + OPENAI_IMAGE_INPUT_MICROS * 2,
      );
      await provider.generateImage({ prompt: "draw" }, context);
      expect(JSON.parse(fetch.mock.calls[0]![1]?.body as string)).toMatchObject({
        model,
        size: "1024x1024",
        quality,
      });
    },
  );

  it("keeps an older model's pictures on the output multiple", () => {
    const legacy = openai("dall-e-3", vi.fn(), "https://images.example.test/v1");
    expect(legacy.prices.imageMicros).toBe(40_000);
    expect(legacy.prices.inputImageMicros).toBeUndefined();
    expect(heldImageMicros(legacy.prices, 1)).toBe(legacy.prices.imageMicros * 2);
    const gemini = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "google/gemini-2.5-flash-image",
    });
    expect(gemini.prices.imageMicros).toBe(40_000);
    expect(gemini.prices.inputImageMicros).toBeUndefined();
    expect(heldImageMicros(gemini.prices, 1)).toBe(80_000);
  });
});

describe("OpenRouter sends the priced ratio and quality", () => {
  it.each([
    ["openai/gpt-image-2", "medium", 1_756],
    ["openai/gpt-image-2.5-sunburst", "high", 1_756],
    ["openai/gpt-image-2.5-flare", "high", 1_756],
    ["openai/gpt-image-2.6-sunburst", "high", 1_756],
    ["openai/gpt-image-2.6-flare", "high", 1_756],
  ] as const)("prices %s from its row and sends %s", async (model, quality, tokens) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
    const provider = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: model,
      fetch,
    });
    expect(provider.prices.imageMicros).toBe(tokens * 30 + 4_000 * 5);
    expect(provider.prices.inputImageMicros).toBe(OPENAI_IMAGE_INPUT_MICROS);
    await provider.generateImage({ prompt: "draw", orientation: "landscape" }, context);
    const body = JSON.parse(fetch.mock.calls[0]![1]?.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      model,
      aspect_ratio: "3:2",
      quality,
    });
    expect(body.size).toBeUndefined();
  });

  it("sends the three documented ratios and not a pixel size", async () => {
    const ratios = [
      ["square", "1:1"],
      ["portrait", "2:3"],
      ["landscape", "3:2"],
    ] as const;
    for (const [orientation, aspect] of ratios) {
      const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
      await new OpenRouterMediaGenerationProvider({
        apiKey: "fake-key",
        imageModel: "openai/gpt-image-2",
        fetch,
      }).generateImage({ prompt: "draw", orientation }, context);
      const body = JSON.parse(fetch.mock.calls[0]![1]?.body as string) as Record<string, unknown>;
      expect(body.aspect_ratio).toBe(aspect);
      expect(body.quality).toBe("medium");
      expect(body.size).toBeUndefined();
    }
  });

  it("sends the fields on OpenRouter's own address and omits them elsewhere", async () => {
    const official = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
    await new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "openai/gpt-image-2.6-flare",
      baseUrl: "https://www.openrouter.ai/api/v1",
      fetch: official,
    }).generateImage({ prompt: "draw" }, context);
    const officialBody = JSON.parse(official.mock.calls[0]![1]?.body as string) as Record<
      string,
      unknown
    >;
    expect(officialBody).toMatchObject({
      aspect_ratio: "1:1",
      quality: "high",
    });
    expect(officialBody.size).toBeUndefined();
    const custom = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
    const customProvider = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "openai/gpt-image-2",
      baseUrl: "https://images.example.test/v1",
      fetch: custom,
    });
    expect(customProvider.prices.imageMicros).toBe(OPENAI_IMAGE_UNPINNED_MICROS);
    await customProvider.generateImage({ prompt: "draw", orientation: "portrait" }, context);
    const body = JSON.parse(custom.mock.calls[0]![1]?.body as string) as Record<string, unknown>;
    expect(body.quality).toBeUndefined();
    expect(body.size).toBeUndefined();
    expect(body.aspect_ratio).toBeUndefined();
  });
});

describe("a non-official host holds the unpinned ceiling", () => {
  it("uses 231000 when size and quality are not sent", async () => {
    expect(OPENAI_IMAGE_UNPINNED_MICROS).toBe(231_000);
    expect(OPENAI_IMAGE_UNPINNED_MICROS).toBeGreaterThanOrEqual(7_024 * 30 + 4_000 * 5);
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
    const custom = openai("gpt-image-2", fetch, "https://images.example.test/v1");
    expect(custom.prices.imageMicros).toBe(231_000);
    expect(custom.prices.inputImageMicros).toBe(OPENAI_IMAGE_INPUT_MICROS);
    await custom.generateImage({ prompt: "draw", orientation: "portrait" }, context);
    const body = JSON.parse(fetch.mock.calls[0]![1]?.body as string) as Record<string, unknown>;
    expect(body.size).toBeUndefined();
    expect(body.quality).toBeUndefined();
    expect(body.aspect_ratio).toBeUndefined();
    expect(openai("gpt-image-2", vi.fn(), "https://eu.api.openai.com/v1").prices.imageMicros).toBe(
      OPENAI_IMAGE_HOLD_MICROS,
    );
    expect(
      openai("gpt-image-2", vi.fn(), "https://api.openai.com.evil.test/v1").prices.imageMicros,
    ).toBe(231_000);
    const hosted = createMediaGenerationProvider({
      MEDIA_GENERATION_PROVIDER: "openai",
      MEDIA_GENERATION_API_KEY: "fake-key",
      MEDIA_GENERATION_IMAGE_MODEL: "gpt-image-2",
      MEDIA_GENERATION_BASE_URL: "https://images.example.test/v1",
    });
    expect(hosted?.prices.imageMicros).toBe(231_000);
    const router = createMediaGenerationProvider({
      MEDIA_GENERATION_PROVIDER: "openrouter",
      MEDIA_GENERATION_API_KEY: "fake-key",
      MEDIA_GENERATION_IMAGE_MODEL: "openai/gpt-image-2.6-sunburst",
      MEDIA_GENERATION_BASE_URL: "https://images.example.test/v1",
    });
    expect(router?.prices.imageMicros).toBe(231_000);
    expect(router?.prices.inputImageMicros).toBe(OPENAI_IMAGE_INPUT_MICROS);
    const official = createMediaGenerationProvider({
      MEDIA_GENERATION_PROVIDER: "openrouter",
      MEDIA_GENERATION_API_KEY: "fake-key",
      MEDIA_GENERATION_IMAGE_MODEL: "openai/gpt-image-2",
    });
    expect(official?.prices.imageMicros).toBe(OPENAI_IMAGE_HOLD_MICROS);
    const gemini = new OpenRouterMediaGenerationProvider({
      apiKey: "fake-key",
      imageModel: "google/gemini-2.5-flash-image",
      baseUrl: "https://images.example.test/v1",
    });
    expect(gemini.prices.imageMicros).toBe(40_000);
  });
});

describe("the three priced image sizes", () => {
  it("offers portrait and landscape on the image tool", () => {
    const tool = computerTools.find((item) => item.name === "generate_image");
    expect(tool?.description).toContain("portrait");
    expect(tool?.description).toContain("landscape");
    expect(tool?.inputSchema).toMatchObject({
      properties: { orientation: { enum: ["square", "portrait", "landscape"] } },
    });
  });

  it("uses the requested shape, then the first picture, and stays on the square ceiling", async () => {
    const requested = [
      ["portrait", "1024x1536"],
      ["landscape", "1536x1024"],
      ["square", "1024x1024"],
    ] as const;
    for (const [orientation, size] of requested) {
      const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
      const provider = openai("gpt-image-2", fetch);
      expect(provider.prices.imageMicros).toBe(1_756 * 30 + 4_000 * 5);
      await provider.generateImage({ prompt: "draw", orientation }, context);
      expect(JSON.parse(fetch.mock.calls[0]![1]?.body as string)).toMatchObject({
        size,
        quality: "medium",
      });
    }
    const measured = [
      [png(1000, 1500), "1024x1536"],
      [png(1500, 1000), "1536x1024"],
      [png(1000, 1000), "1024x1024"],
      [png(1000, 1100), "1024x1024"],
      [png(1000, 1300), "1024x1536"],
    ] as const;
    for (const [bytes, size] of measured) {
      const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
      await openai("gpt-image-2.5-flare", fetch).generateImage(
        { prompt: "fix", images: [{ bytes, mimeType: "image/png" }] },
        context,
      );
      expect(JSON.parse(fetch.mock.calls[0]![1]?.body as string)).toMatchObject({
        size,
        quality: "high",
      });
    }
    const override = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
    await openai("gpt-image-2.6-sunburst", override).generateImage(
      {
        prompt: "fix",
        orientation: "landscape",
        images: [{ bytes: png(1000, 1500), mimeType: "image/png" }],
      },
      context,
    );
    expect(JSON.parse(override.mock.calls[0]![1]?.body as string).size).toBe("1536x1024");
    const unread = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
    await openai("gpt-image-2.6-flare", unread).generateImage(
      { prompt: "fix", images: [picture] },
      context,
    );
    expect(JSON.parse(unread.mock.calls[0]![1]?.body as string).size).toBe("1024x1024");
    const ignored = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(imageBody());
    await openai("gpt-image-2", ignored).generateImage(
      { prompt: "draw", orientation: "wide" as "square" },
      context,
    );
    expect(JSON.parse(ignored.mock.calls[0]![1]?.body as string)).toMatchObject({
      size: "1024x1024",
      quality: "medium",
    });
  });

  it("passes a real orientation through the tool and holds each input picture at 211000", async () => {
    const provider = new FakeMediaGenerationProvider();
    Object.assign(provider, {
      prices: { imageMicros: 72_680, videoMicros: 0, inputImageMicros: OPENAI_IMAGE_INPUT_MICROS },
      pricesListed: { image: true, video: false },
    });
    const generate = vi.spyOn(provider, "generateImage");
    const attach = vi.fn().mockResolvedValue({
      artifactId: "artifact",
      block: { kind: "image", artifactId: "artifact", name: "generated.png" },
    });
    const images = [{ bytes: new Uint8Array([1]), mimeType: "image/png" as const }];
    const options = {
      name: "generate_image" as const,
      executionId: "execution",
      provider,
      source: { kind: "connection" as const, connectionId: "connection", model: "gpt-image-2" },
      prisma: {
        externalEffect: {
          findFirst: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({
            id: "local-job",
            status: "media_submitting",
            request: {},
            result: { provider: "fake" },
          }),
          update: vi.fn(),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          delete: vi.fn(),
        },
        artifact: { findFirst: vi.fn().mockResolvedValue(null) },
      } as unknown as PrismaClient,
      context,
      run: { id: "run", threadId: "thread", botId: "bot", spaceId: "space", userId: "owner" },
      attach,
      publish: vi.fn(),
    };
    await generateMediaFromTool({
      ...options,
      args: { prompt: "a poster", orientation: "portrait" },
      images,
    });
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: "a poster", orientation: "portrait" }),
      context,
    );
    expect(attach.mock.calls[0]![2].spend).toMatchObject({
      costMicros: 72_680 + OPENAI_IMAGE_INPUT_MICROS,
      estimated: true,
    });
    generate.mockClear();
    await generateMediaFromTool({
      ...options,
      executionId: "next",
      args: { prompt: "a poster", orientation: "4k" },
    });
    expect(generate.mock.calls[0]![0]).not.toHaveProperty("orientation");
  });
});
