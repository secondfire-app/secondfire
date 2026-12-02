import { listPiCatalog } from "@rakazo/adapters";
import type { Actor, MessageBlock } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { afterEach, expect, it, vi } from "vitest";
import { assertThreadImageInput } from "./threads/thread-image-admission.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it.each([
  { images: true, unavailable: false },
  { images: false, unavailable: false },
  { images: true, unavailable: true },
  { images: false, unavailable: true },
])(
  "admits images with the effective model: images=$images, unavailable=$unavailable",
  async ({ images, unavailable }) => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "openrouter:api-key");
    const candidates = listPiCatalog().filter(
      (entry) => entry.provider === "openrouter" && !entry.placeholder,
    );
    const chosen = candidates.find((entry) => entry.images === images)!;
    const fallback = candidates.find((entry) => entry.images === !images)!;
    const actor = { userId: "person-a", spaceId: "space-a" } as Actor;
    const credential = {
      id: "own",
      userId: actor.userId,
      provider: "openrouter",
      secretId: "secret-a",
      userPreferences: [],
    };
    const findFirst = vi.fn(async () => ({
      id: "pref",
      ...actor,
      botId: null,
      groupId: "group-a",
      provider: chosen.provider,
      modelId: unavailable ? "retired-embedding-model" : chosen.id,
      credentialId: "organization:office",
      thinkingLevel: null,
      unavailableModel: null,
      noticeId: null,
    }));
    const company = {
      id: "office",
      provider: chosen.provider,
      modelId: chosen.id,
      grantedModels: [{ modelId: chosen.id }],
      ciphertext: "invented-key",
      secretId: "company-secret",
      label: "Office model",
      supportsImages: images,
      createdAt: new Date(0),
    };
    const prisma = {
      organizationModelConnection: {
        findMany: vi.fn(async () => [company]),
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: { id: string; grantedModels?: { some: { modelId: string } } };
          }) =>
            where.id === company.id &&
            (!where.grantedModels || where.grantedModels.some.modelId === chosen.id)
              ? company
              : null,
        ),
      },
      $executeRaw: vi.fn(async () => 1),
      chatModelPreference: { findFirst, updateMany: vi.fn(async () => ({ count: 1 })) },
      bot: {
        findFirst: vi.fn(async () => ({ modelProvider: null, modelId: null, thinkingLevel: null })),
      },
      userModelCredential: {
        findFirst: vi.fn(async () => credential),
        findMany: vi.fn(async () => [credential]),
      },
      userModelPreference: { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null) },
      spaceMember: { findUnique: vi.fn(async () => null) },
      userModelRoleChoice: { findMany: vi.fn(async () => []) },
      spaceSettingOverride: { findUnique: vi.fn(async () => null) },
      spaceModelRoleChoice: { findMany: vi.fn(async () => []) },
      secret: { findFirst: vi.fn(async () => ({ id: "secret-a", ciphertext: "invented-key" })) },
      deploymentSettings: {
        findUnique: vi.fn(async () => ({
          defaultModelProvider: fallback.provider,
          defaultModelId: fallback.id,
        })),
      },
    } as unknown as PrismaClient;
    vi.stubEnv("RAKAZO_LIVE_MODEL_CATALOG", "on");
    const fetch = vi.fn(async () => {
      throw new Error("Network forbidden during image send");
    });
    vi.stubGlobal("fetch", fetch);
    const load = vi.fn(async (value: string) => value);
    const result = assertThreadImageInput(
      prisma,
      actor,
      "agent-a",
      [{ kind: "image", artifactId: "invented" }] as MessageBlock[],
      undefined,
      { secrets: { load }, deployment: null },
      "group-a",
    );
    if (unavailable) await expect(result).rejects.toThrow("non è disponibile");
    else if (images) await expect(result).resolves.toBeUndefined();
    else await expect(result).rejects.toMatchObject({ code: "CONFLICT" });
    expect(fetch).not.toHaveBeenCalled();
    expect(prisma.userModelCredential.findFirst).not.toHaveBeenCalled();
    // Local secret reads validate this connection; they must never trigger provider I/O.
    expect(prisma.chatModelPreference.updateMany).not.toHaveBeenCalled();
    expect(findFirst).toHaveBeenCalledWith({
      where: { userId: actor.userId, spaceId: actor.spaceId, groupId: "group-a" },
    });
  },
);
