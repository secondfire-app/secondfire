import { listPiCatalog, resolveChatModelPreference } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { afterEach, expect, it, vi } from "vitest";
import { koalaImageModelChoice } from "./koala-image-model-choice.js";

const actor = { userId: "person", spaceId: "space" } as Actor;
const bot = { modelProvider: null, modelId: null, thinkingLevel: null };
afterEach(() => vi.unstubAllGlobals());
it.each(["removed connection", "undescribable model", "live-only model"])(
  "uses the execution's read-only choice when admitting images: %s",
  async (scenario) => {
    const modelId =
      scenario === "undescribable model"
        ? "retired-embedding-model"
        : scenario === "live-only model"
          ? "gpt-koala-live-only-test"
          : listPiCatalog().find((entry) => entry.provider === "openai" && !entry.placeholder)!.id;
    const credential = {
      id: "owned",
      userId: actor.userId,
      provider: "openai",
      secretId: "secret",
      userPreferences: [],
    };
    const write = vi.fn(() => {
      throw new Error("Admission must not write");
    });
    const prisma = {
      chatModelPreference: {
        findFirst: vi.fn(async () => ({
          provider: "openai",
          modelId,
          credentialId: "owned",
          thinkingLevel: null,
        })),
        updateMany: write,
      },
      userModelCredential: {
        findFirst: vi.fn(async () => (scenario === "removed connection" ? null : credential)),
      },
      secret: { findFirst: vi.fn(async () => ({ id: "secret", ciphertext: "invented" })) },
    } as unknown as PrismaClient;
    const secrets = { load: vi.fn(async (text: string) => text) };
    const fetch = vi.fn(async () => {
      throw new Error("Admission must not use the network");
    });
    vi.stubGlobal("fetch", fetch);
    const expected =
      scenario === "live-only model"
        ? {
            modelProvider: "openai",
            modelId: "gpt-koala-live-only-test",
            thinkingLevel: null,
            credentialId: "owned",
          }
        : bot;
    const admission = await koalaImageModelChoice(
      prisma,
      actor,
      "agent",
      bot,
      undefined,
      null,
      secrets,
    );
    expect(admission).toMatchObject(expected);
    expect(
      await resolveChatModelPreference(
        { prisma, secretStore: secrets },
        {
          run: { ...actor, ...bot, botId: "agent", trigger: "user" },
          bot,
          groupId: null,
          fromUser: true,
        },
      ),
    ).toMatchObject(expected);
    expect(write).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  },
);
