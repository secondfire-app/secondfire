import * as adapters from "@rakazo/adapters";
import { testCompanyModelRow } from "@rakazo/adapters/koala-access-executor-test-support";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VoiceDeps } from "./voice.js";
import { updateVoiceSpeechModel } from "./voice.js";

const actor = { userId: "user-1", spaceId: "space-1" } as Actor;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("updateVoiceSpeechModel", () => {
  async function speechDeps(
    preference: { voiceId: string; isDefault: boolean } | null,
    {
      overridden = false,
      provider = "fish-audio",
      model = provider === "elevenlabs" ? "eleven_v4" : provider === "openrouter" ? "a/b" : "s1",
    }: { overridden?: boolean; provider?: string; model?: string } = {},
  ) {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "");
    const connection = testCompanyModelRow(actor, { provider, modelId: model });
    const [grant] = await adapters.companyVoiceChoices(
      { organizationModelConnection: connection } as unknown as PrismaClient,
      actor,
    );
    if (!grant) throw new Error("Concessione vocale assente nel banco");
    const credential = {
      koalaVoiceModel: grant.id,
      id: "cred-1",
      userId: actor.userId,
      provider,
      secretId: "secret-1",
    };
    const table = () => ({
      findUnique: vi.fn().mockResolvedValue(preference),
      findFirst: vi.fn().mockResolvedValue(preference ? { ...preference, credential } : null),
      updateMany: vi.fn(),
      upsert: vi
        .fn()
        .mockImplementation(async ({ update }: { update: { speechModel: string | null } }) => ({
          voiceId: preference?.voiceId ?? "",
          isDefault: preference?.isDefault ?? false,
          speechModel: update.speechModel,
        })),
    });
    const prisma = {
      organizationModelConnection: connection,
      userVoiceCredential: { findFirst: vi.fn().mockResolvedValue(credential) },
      spaceSettingOverride: {
        findUnique: vi.fn().mockResolvedValue(overridden ? { setting: "voice" } : null),
      },
      secret: { findFirst: vi.fn().mockResolvedValue({ id: "secret-1", ciphertext: "sealed" }) },
      userVoicePreference: table(),
      spaceVoicePreference: table(),
      $queryRaw: vi.fn().mockResolvedValue([{ locked: 1 }]),
      $transaction: vi.fn(),
    };
    prisma.$transaction.mockImplementation(async (callback: (tx: typeof prisma) => unknown) =>
      callback(prisma),
    );
    return {
      deps: {
        prisma,
        secrets: { put: vi.fn(), load: vi.fn().mockResolvedValue("or-key-12345") },
      } as unknown as VoiceDeps,
      account: prisma.userVoicePreference,
      space: prisma.spaceVoicePreference,
    };
  }

  it("stores the override without changing the selected voice", async () => {
    const { deps, account, space } = await speechDeps({ voiceId: "voice-1", isDefault: false });

    await expect(
      updateVoiceSpeechModel(deps, actor, { provider: "fish-audio", speechModel: " s1 " }),
    ).resolves.toMatchObject({
      provider: "fish-audio",
      voiceId: "voice-1",
      speechModel: "s1",
      isDefault: false,
    });
    expect(account.upsert).toHaveBeenCalledWith({
      where: { userId_credentialId: { userId: actor.userId, credentialId: "cred-1" } },
      create: { userId: actor.userId, credentialId: "cred-1", speechModel: "s1" },
      update: { speechModel: "s1" },
    });
    expect(account.updateMany).not.toHaveBeenCalled();
    expect(space.upsert).not.toHaveBeenCalled();
  });

  it("stores an ElevenLabs speech model", async () => {
    const { deps, account } = await speechDeps(
      { voiceId: "rachel", isDefault: true },
      { provider: "elevenlabs" },
    );

    await expect(
      updateVoiceSpeechModel(deps, actor, { provider: "elevenlabs", speechModel: "eleven_v4" }),
    ).resolves.toMatchObject({
      provider: "elevenlabs",
      voiceId: "rachel",
      speechModel: "eleven_v4",
    });
    expect(account.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { speechModel: "eleven_v4" } }),
    );
  });

  it("rejects a blank or different model without changing the selected grant", async () => {
    const { deps, account } = await speechDeps({ voiceId: "voice-1", isDefault: true });
    for (const speechModel of [" ", "s2"]) {
      await expect(
        updateVoiceSpeechModel(deps, actor, { provider: "fish-audio", speechModel }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(account.upsert).not.toHaveBeenCalled();
    expect(account.updateMany).not.toHaveBeenCalled();
  });

  it("stores a model before a voice is chosen without replacing the default", async () => {
    const { deps, account } = await speechDeps(null);

    await expect(
      updateVoiceSpeechModel(deps, actor, { provider: "fish-audio", speechModel: "s1" }),
    ).resolves.toMatchObject({
      provider: "fish-audio",
      voiceId: "",
      speechModel: "s1",
      isDefault: false,
    });
    expect(account.upsert).toHaveBeenCalledOnce();
    expect(account.updateMany).not.toHaveBeenCalled();
  });

  it("writes the Space's own copy in a Space that overrides voice", async () => {
    const { deps, account, space } = await speechDeps(
      { voiceId: "voice-1", isDefault: true },
      { overridden: true },
    );

    await updateVoiceSpeechModel(deps, actor, { provider: "fish-audio", speechModel: "s1" });

    expect(space.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          spaceId_userId_credentialId: {
            spaceId: actor.spaceId,
            userId: actor.userId,
            credentialId: "cred-1",
          },
        },
        update: { speechModel: "s1" },
      }),
    );
    expect(account.upsert).not.toHaveBeenCalled();
  });

  it("rejects speech models for other providers before writing", async () => {
    const { deps, account } = await speechDeps({ voiceId: "voice-1", isDefault: true });

    await expect(
      updateVoiceSpeechModel(deps, actor, { provider: "openai", speechModel: "s1" }),
    ).rejects.toThrow("Questo servizio vocale non consente di scegliere il modello.");
    expect(account.upsert).not.toHaveBeenCalled();
  });

  describe("for a provider whose models have their own voices", () => {
    function modelVoices(...ids: string[]) {
      const listVoices = vi.fn().mockResolvedValue(ids.map((id) => ({ id, label: id })));
      vi.spyOn(adapters, "createVoiceProvider").mockReturnValue({ listVoices } as never);
      return listVoices;
    }

    it("moves to the first voice of the new model when the current one is not listed", async () => {
      const { deps, account } = await speechDeps(
        { voiceId: "alloy", isDefault: true },
        { provider: "openrouter", model: "mistral/v" },
      );
      const listVoices = modelVoices("en_paul", "fr_marie");

      await expect(
        updateVoiceSpeechModel(deps, actor, { provider: "openrouter", speechModel: "mistral/v" }),
      ).resolves.toMatchObject({ speechModel: "mistral/v" });

      expect(listVoices).toHaveBeenCalledWith("or-key-12345", expect.anything(), {
        model: "mistral/v",
      });
      expect(account.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: { speechModel: "mistral/v", voiceId: "en_paul" } }),
      );
    });

    it("keeps the current voice when the new model has it", async () => {
      const { deps, account } = await speechDeps(
        { voiceId: "alloy", isDefault: true },
        { provider: "openrouter" },
      );
      modelVoices("nova", "alloy");

      await updateVoiceSpeechModel(deps, actor, { provider: "openrouter", speechModel: "a/b" });

      expect(account.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: { speechModel: "a/b" } }),
      );
    });

    it("still saves the model when the voices cannot be listed", async () => {
      const { deps, account } = await speechDeps(
        { voiceId: "alloy", isDefault: true },
        { provider: "openrouter" },
      );
      modelVoices().mockRejectedValue(new Error("catalog down"));

      await expect(
        updateVoiceSpeechModel(deps, actor, { provider: "openrouter", speechModel: "a/b" }),
      ).resolves.toMatchObject({ speechModel: "a/b", voiceId: "alloy" });
      expect(account.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: { speechModel: "a/b" } }),
      );
    });

    it("abandons the save when the grant is revoked while reading the voice list", async () => {
      const { deps, account, space } = await speechDeps(
        { voiceId: "alloy", isDefault: true },
        { provider: "openrouter" },
      );
      const voices = modelVoices();
      voices.mockImplementationOnce(async () => {
        vi.spyOn(deps.prisma.organizationModelConnection, "findFirst").mockResolvedValue(null);
        return [{ id: "another", label: "Another voice" }];
      });
      await expect(
        updateVoiceSpeechModel(deps, actor, {
          provider: "openrouter",
          speechModel: "a/b",
        }),
      ).rejects.toThrow();
      expect(voices).toHaveBeenCalledOnce();
      expect(account.upsert).not.toHaveBeenCalled();
      expect(space.upsert).not.toHaveBeenCalled();
    });

    it("keeps the voice when the new model lists none", async () => {
      const { deps, account } = await speechDeps(
        { voiceId: "alloy", isDefault: true },
        { provider: "openrouter" },
      );
      modelVoices();

      await updateVoiceSpeechModel(deps, actor, { provider: "openrouter", speechModel: "a/b" });

      expect(account.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: { speechModel: "a/b" } }),
      );
    });
  });
});
