import { createHash } from "node:crypto";
import type { SecretStore } from "@rakazo/adapter-kit";
import { VoiceAccountError } from "@rakazo/adapter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { testCompanyModelRow } from "../koala-access-executor.test-support.js";
import { serializeModelSecret } from "../models/model-secret.js";
import type { VoiceKeyDeps } from "./voice-model-connection.js";
import {
  modelConnectionVoiceSecret,
  parseModelConnectionVoiceSecret,
  resolveVoiceKey,
} from "./voice-model-connection.js";

const scope = { userId: "user-1", spaceId: "space-1" };

const modelFor = (provider: string) => (provider === "xai" ? "tts" : "openai/gpt-4o-mini-tts");

function fixture(provider: string, plaintext?: string) {
  const model = modelFor(provider);
  const connection = "company-fixture";
  const table = testCompanyModelRow(
    scope,
    { provider, modelId: model },
    { id: "company-material", ciphertext: "sealed-fixture" },
    connection,
  );
  const prisma = {
    organizationModelConnection: plaintext
      ? table
      : { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null) },
    userModelCredential: { findMany: vi.fn() },
    secret: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  };
  const secretStore: Pick<SecretStore, "load" | "put"> = {
    load: vi.fn(async () => plaintext ?? ""),
    put: vi.fn(),
  };
  const deps = { prisma, secretStore } as unknown as VoiceKeyDeps;
  const id = createHash("sha256")
    .update(connection.length + ":" + connection + model)
    .digest("hex");
  return {
    prisma,
    secretStore,
    resolve: (marker = modelConnectionVoiceSecret(id)) =>
      resolveVoiceKey(deps, scope, provider, marker),
  };
}

describe("resolveVoiceKey", () => {
  afterEach(() => vi.unstubAllEnvs());
  it.each([
    ["xai", "personal-voice-key"],
    ["openai", modelConnectionVoiceSecret()],
    ["xai", modelConnectionVoiceSecret()],
    ["xai", modelConnectionVoiceSecret("old-account")],
  ])(
    "rejects a saved personal key or account link for %s without opening any secret",
    async (provider, marker) => {
      const { resolve, secretStore, prisma } = fixture(provider!, "invented-company-secret");
      await expect(resolve(marker)).rejects.toThrow(/azienda/);
      expect(secretStore.load).not.toHaveBeenCalled();
      expect(prisma.userModelCredential.findMany).not.toHaveBeenCalled();
      expect(prisma.secret.findFirst).not.toHaveBeenCalled();
    },
  );

  it("uses only the selected company's xAI key", async () => {
    const { resolve, prisma } = fixture("xai", "company-xai-key");
    await expect(resolve()).resolves.toBe("company-xai-key");
    expect(prisma.userModelCredential.findMany).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "enforces the company OpenRouter retention policy (ZDR: %s)",
    async (zdr) => {
      const { resolve } = fixture(
        "openrouter",
        serializeModelSecret({
          kind: "api_key",
          key: "openrouter-key",
          ...(zdr ? { zeroDataRetention: true } : {}),
        }),
      );
      if (zdr) await expect(resolve()).rejects.toBeInstanceOf(VoiceAccountError);
      else await expect(resolve()).resolves.toBe("openrouter-key");
    },
  );

  it("refuses a named company model that leaves the deployment allowlist", async () => {
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "openrouter");
    const { resolve, secretStore } = fixture("xai", "fixture");
    await expect(resolve()).rejects.toBeInstanceOf(VoiceAccountError);
    expect(secretStore.load).not.toHaveBeenCalled();
  });

  it("uses a current company Grok subscription without refreshing it", async () => {
    const { resolve, prisma } = fixture(
      "xai",
      serializeModelSecret({
        kind: "oauth",
        credential: {
          type: "oauth",
          access: "invented-access",
          refresh: "invented-refresh",
          expires: Date.now() + 3600_000,
        },
      }),
    );
    await expect(resolve()).resolves.toBe("invented-access");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([undefined, serializeModelSecret({ kind: "oauth", reconnectRequired: true })])(
    "tells the member that the company must supply a usable connection",
    async (secret) => {
      const { resolve } = fixture("xai", secret);
      await expect(resolve()).rejects.toBeInstanceOf(VoiceAccountError);
      await expect(resolve()).rejects.toThrow(/azienda/);
    },
  );
});

describe("parseModelConnectionVoiceSecret", () => {
  it("reads the link, including one saved before a connection could be chosen", () => {
    expect(parseModelConnectionVoiceSecret(modelConnectionVoiceSecret("model-1"))).toEqual({
      credentialId: "model-1",
    });
    // Rows saved by the first release hold exactly this string.
    expect(parseModelConnectionVoiceSecret('{"kind":"model_connection"}')).toEqual({});
  });

  it("treats anything else as a pasted key", () => {
    for (const key of [
      "xai-test-key",
      '{"kind":"model_connection","credentialId":42}',
      '{"kind":"model_connection",',
      ' {"kind":"model_connection"}',
      '{"kind":"api_key"}',
      '{"kind":"model_connection","note":"a pasted key"}',
      '{"kind":"model_connection","credentialId":"model-1","note":"a pasted key"}',
      '{"credentialId":"model-1","kind":"model_connection"}',
    ]) {
      expect(parseModelConnectionVoiceSecret(key)).toBeUndefined();
    }
  });
});
