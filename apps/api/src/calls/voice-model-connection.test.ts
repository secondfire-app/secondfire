import { createHash } from "node:crypto";
import { VoiceAccountError } from "@rakazo/adapter-kit";
import * as adapters from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import * as db from "@rakazo/db";
import { createLogger, createTestSink, installLogger } from "@rakazo/logging";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VoiceDeps } from "./voice.js";
import {
  mountVoiceHttpRoutes,
  persistVoiceCredential,
  synthesizeVoice,
  withVoiceConnection,
} from "./voice.js";
import { accountVoiceCatalog, voiceCredentialLink } from "./voice-model-connection.js";

const actor = { userId: "user-1", spaceId: "space-1" } as Actor;

const xaiModelCredential = {
  id: "model-cred-1",
  userId: actor.userId,
  provider: "xai",
  label: "xAI",
  secretId: "model-secret",
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

const named = (connectionId: string, model = "tts") =>
  createHash("sha256")
    .update(connectionId.length + ":" + connectionId + model)
    .digest("hex");
/** Each returned row is a granted company model. The personal table must stay unread. */
function modelConnectionDeps(
  plaintexts: Record<string, string>,
  overrides: Record<string, unknown> = {},
  rows = [xaiModelCredential],
) {
  const match = (where: {
    id?: string;
    provider?: string;
    grantedModels?: { some: { modelId: string } };
  }) =>
    rows
      .filter(
        (row) =>
          (!where.id || row.id === where.id) &&
          (!where.provider || where.provider === row.provider) &&
          (!where.grantedModels || where.grantedModels.some.modelId === "tts"),
      )
      .map((row) => ({
        ...row,
        modelId: "tts",
        grantedModels: [{ modelId: "tts" }],
        ciphertext: "cipher:" + row.secretId,
      }));
  return {
    prisma: {
      organizationModelConnection: {
        findMany: vi.fn(async ({ where }) => match(where)),
        findFirst: vi.fn(async ({ where }) => match(where)[0] ?? null),
      },
      secret: { findFirst: vi.fn() },
      userModelCredential: { findMany: vi.fn() },
      ...overrides,
    },
    secrets: {
      load: vi.fn(async (ciphertext: string) => plaintexts[ciphertext.replace(/^cipher:/, "")]),
      put: vi.fn().mockResolvedValue({ id: "voice-secret", ciphertext: "cipher:voice-secret" }),
    },
  };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("synthesizeVoice through a model connection", () => {
  const linkedPreference = {
    isDefault: true,
    voiceId: "eve",
    speechModel: null,
    credential: {
      id: "cred-1",
      koalaVoiceModel: named("model-cred-1"),
      userId: actor.userId,
      provider: "xai",
      secretId: "voice-secret",
      createdAt: new Date(0),
      updatedAt: new Date(0),
    },
  };
  const voicePrisma = {
    aiDataConsent: { findFirst: vi.fn().mockResolvedValue({ recipientKey: "allowed" }) },
    spaceSettingOverride: { findUnique: vi.fn().mockResolvedValue(null) },
    userVoicePreference: { findFirst: vi.fn().mockResolvedValue(linkedPreference) },
  };

  it("speaks with the model connection's key", async () => {
    const synthesize = vi
      .fn()
      .mockResolvedValue({ bytes: new Uint8Array(), mimeType: "audio/mpeg" });
    vi.spyOn(adapters, "createVoiceProvider").mockReturnValue({ synthesize } as never);
    const deps = modelConnectionDeps(
      {
        "voice-secret": adapters.modelConnectionVoiceSecret(),
        "model-secret": "xai-model-key",
      },
      voicePrisma,
    ) as unknown as VoiceDeps;

    await synthesizeVoice(deps, actor, { text: "Hello" });

    expect(synthesize.mock.calls[0]?.[0]).toMatchObject({
      apiKey: "xai-model-key",
      voiceId: "eve",
    });
  });

  it("speaks with the model connection it was linked to, not the newest one", async () => {
    const synthesize = vi
      .fn()
      .mockResolvedValue({ bytes: new Uint8Array(), mimeType: "audio/mpeg" });
    vi.spyOn(adapters, "createVoiceProvider").mockReturnValue({ synthesize } as never);
    const newest = { ...xaiModelCredential, id: "model-cred-new", secretId: "model-secret-new" };
    const linked = { ...xaiModelCredential, id: "model-cred-old", secretId: "model-secret-old" };
    const deps = modelConnectionDeps(
      {
        "voice-secret": adapters.modelConnectionVoiceSecret("model-cred-old"),
        "model-secret-new": "xai-newest-key",
        "model-secret-old": "xai-linked-key",
      },
      {
        ...voicePrisma,
        userVoicePreference: {
          findFirst: async () => ({
            ...linkedPreference,
            credential: { ...linkedPreference.credential, koalaVoiceModel: named(linked.id) },
          }),
        },
      },
      [newest, linked],
    ) as unknown as VoiceDeps;

    await synthesizeVoice(deps, actor, { text: "Hello" });

    expect(synthesize.mock.calls[0]?.[0]).toMatchObject({ apiKey: "xai-linked-key" });
  });

  it("asks to reconnect the model provider once that connection is gone", async () => {
    const synthesize = vi.fn();
    vi.spyOn(adapters, "createVoiceProvider").mockReturnValue({ synthesize } as never);
    const deps = modelConnectionDeps(
      { "voice-secret": adapters.modelConnectionVoiceSecret() },
      voicePrisma,
      [],
    ) as unknown as VoiceDeps;
    const app = new Hono();
    const voiceOriginEnv = {
      webOrigin: "https://app.example.test",
      apiUrl: "https://api.example.test",
      authUrl: "https://app.example.test",
    };
    mountVoiceHttpRoutes(app, deps, async () => actor, voiceOriginEnv);

    const response = await app.request("/api/voice/speak", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "Hello" }),
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("azienda"),
    });
    expect(synthesize).not.toHaveBeenCalled();
  });
});

describe("voiceCredentialLink", () => {
  const linked = { provider: "xai", secretId: "voice-secret" };
  const depsWith = (plaintexts: Record<string, string>) => {
    const deps = modelConnectionDeps(plaintexts);
    return { deps: deps as unknown as VoiceDeps, load: deps.secrets.load, raw: deps };
  };

  it("returns only the stored named company identifier", async () => {
    const { deps, load } = depsWith({ "voice-secret": "invented-sensitive" });
    await expect(
      voiceCredentialLink(deps, actor, { ...linked, koalaVoiceModel: named("chosen") }),
    ).resolves.toEqual({ hasKey: false, modelCredentialId: named("chosen") });
    expect(load).not.toHaveBeenCalled();
  });
  it.each(["openai", "xai"])(
    "hides older saved keys and account links for %s",
    async (provider) => {
      const { deps, load, raw } = depsWith({
        "voice-secret": adapters.modelConnectionVoiceSecret("old-account"),
      });
      raw.prisma.secret.findFirst.mockRejectedValue(new Error("unreadable old secret"));
      expect(await voiceCredentialLink(deps, actor, { ...linked, provider })).toEqual({
        hasKey: false,
      });
      expect(load).not.toHaveBeenCalled();
      expect(raw.prisma.secret.findFirst).not.toHaveBeenCalled();
    },
  );
});

describe("accountVoiceCatalog", () => {
  async function catalogFor(modelCredentials: Array<typeof xaiModelCredential>) {
    const deps = modelConnectionDeps({}, {}, modelCredentials) as unknown as VoiceDeps;
    return accountVoiceCatalog(deps, actor);
  }

  it("lists each of the account's model connections a provider can use for voice", async () => {
    const second = { ...xaiModelCredential, id: "model-cred-2", label: "xAI 2" };
    const catalog = await catalogFor([xaiModelCredential, second]);
    expect(catalog.find((entry) => entry.id === "xai")?.modelConnections).toEqual([
      { id: named(xaiModelCredential.id), label: "xAI · tts" },
      { id: named(second.id), label: "xAI 2 · tts" },
    ]);
    expect(catalog.filter((entry) => entry.modelConnections)).toHaveLength(1);
    expect(catalog.some((entry) => entry.modelSignIn)).toBe(false);
  });
  it("returns names of the exact company models without touching their secrets", async () => {
    const raw = modelConnectionDeps({}, {}, [{ ...xaiModelCredential, label: "Voce logistica" }]);
    const catalog = await accountVoiceCatalog(raw as unknown as VoiceDeps, actor);
    expect(catalog.find((entry) => entry.id === "xai")?.modelConnections?.[0]?.label).toBe(
      "Voce logistica · tts",
    );
    expect(raw.secrets.load).not.toHaveBeenCalled();
  });
  it("offers local voices only when the company has granted none", async () => {
    expect((await catalogFor([])).every((entry) => entry.id === "macos")).toBe(true);
  });
  it("drops the provider when Koala or the deployment refuses it", async () => {
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "openrouter");
    expect((await catalogFor([xaiModelCredential])).some((entry) => entry.id === "xai")).toBe(
      false,
    );
  });
  it("reports an unavailable company catalogue", async () => {
    const raw = modelConnectionDeps({}, {});
    const error = new Error("database unavailable");
    raw.prisma.organizationModelConnection.findMany.mockRejectedValueOnce(error);
    await expect(accountVoiceCatalog(raw as unknown as VoiceDeps, actor)).rejects.toBe(error);
  });
});

describe("persistVoiceCredential through a model connection", () => {
  function linkedDeps(
    modelCredentials = [xaiModelCredential],
    plaintexts: Record<string, string> = { "model-secret": "xai-model-key" },
  ) {
    const tx = {
      userVoiceCredential: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: "cred-1", provider: "xai" }),
      },
      secret: { create: vi.fn().mockResolvedValue({ id: "voice-secret" }) },
      spaceSettingOverride: { findUnique: vi.fn().mockResolvedValue(null) },
      $queryRaw: vi.fn().mockResolvedValue([{ locked: 1 }]),
    };
    const deps = modelConnectionDeps(
      plaintexts,
      { $transaction: vi.fn((run: (client: typeof tx) => unknown) => run(tx)) },
      modelCredentials,
    );
    return { deps: deps as unknown as VoiceDeps, put: deps.secrets.put };
  }

  function stubProvider() {
    const verify = vi.fn().mockResolvedValue({ ok: true });
    const listVoices = vi.fn().mockResolvedValue([{ id: "eve", label: "Eve" }]);
    vi.spyOn(adapters, "createVoiceProvider").mockReturnValue({ verify, listVoices } as never);
    vi.spyOn(db, "selectVoicePreference").mockResolvedValue(undefined as never);
    return { verify, listVoices };
  }

  const pick = (company = xaiModelCredential) => ({
    provider: "xai",
    plaintext: "",
    modelCredentialId: named(company.id),
  });
  it("lists voices for the selected company model and stores only the link", async () => {
    const { listVoices, verify } = stubProvider();
    const { deps, put } = linkedDeps();
    const saved = await persistVoiceCredential(deps, actor, pick());
    expect(listVoices).toHaveBeenCalledWith("xai-model-key", expect.anything(), { model: "tts" });
    expect(verify).not.toHaveBeenCalled();
    expect(put).toHaveBeenCalledWith(
      adapters.modelConnectionVoiceSecret(named(xaiModelCredential.id)),
      expect.anything(),
    );
    expect(JSON.stringify(put.mock.calls)).not.toContain("xai-model-key");
    expect(saved).toMatchObject({
      provider: "xai",
      hasKey: false,
      voiceId: "eve",
      speechModel: "tts",
    });
  });
  it("uses the chosen company connection when another grants the same model", async () => {
    const { listVoices } = stubProvider();
    const second = { ...xaiModelCredential, id: "other", secretId: "secret-other" };
    const { deps, put } = linkedDeps([xaiModelCredential, second], {
      "model-secret": "first",
      "secret-other": "second",
    });
    expect(await persistVoiceCredential(deps, actor, pick(second))).toMatchObject({
      modelCredentialId: named(second.id),
    });
    expect(listVoices).toHaveBeenCalledWith("second", expect.anything(), { model: "tts" });
    expect(put).toHaveBeenCalledWith(
      adapters.modelConnectionVoiceSecret(named(second.id)),
      expect.anything(),
    );
  });
  it.each(["own-key", "no-selection", "other-account", "other-provider", "other-model"])(
    "refuses %s before saving",
    async (which) => {
      const { listVoices } = stubProvider();
      const { deps, put } = linkedDeps();
      const input =
        which === "own-key"
          ? { ...pick(), plaintext: "personal" }
          : which === "no-selection"
            ? { provider: "xai", plaintext: "" }
            : which === "other-model"
              ? { ...pick(), speechModel: "unassigned" }
              : which === "other-provider"
                ? { ...pick(), provider: "openai" }
                : { ...pick(), modelCredentialId: named("unknown") };
      await expect(persistVoiceCredential(deps, actor, input)).rejects.toThrow(/azienda|aziendale/);
      expect(put).not.toHaveBeenCalled();
      expect(listVoices).not.toHaveBeenCalled();
    },
  );
  it("hides raw errors while opening the company key", async () => {
    const { listVoices } = stubProvider();
    const { deps, put } = linkedDeps();
    vi.spyOn(adapters, "resolveCompanyVoice").mockRejectedValueOnce(
      new Error("private provider response"),
    );
    await expect(persistVoiceCredential(deps, actor, pick())).rejects.toThrow(/aziendale/);
    expect(put).not.toHaveBeenCalled();
    expect(listVoices).not.toHaveBeenCalled();
  });
  it.each([
    ["VOICE_KEY_REJECTED", /azienda/],
    ["VOICE_OUT_OF_CREDIT", /credito/],
    [undefined, /limite/],
  ] as const)(
    "reports a voice account failure without saving the choice (%s)",
    async (code, message) => {
      const { listVoices } = stubProvider();
      const { deps, put } = linkedDeps();
      listVoices.mockRejectedValueOnce(
        new VoiceAccountError(
          code,
          code === "VOICE_OUT_OF_CREDIT" ? "credito esaurito" : "limite raggiunto",
        ),
      );
      await expect(persistVoiceCredential(deps, actor, pick())).rejects.toThrow(message);
      expect(put).not.toHaveBeenCalled();
    },
  );
});

describe("linked voice failures", () => {
  it("hides refresh and provider response text", async () => {
    const sink = createTestSink();
    installLogger(createLogger({ service: "test", level: "warn", sinks: [sink] }));
    try {
      await expect(
        withVoiceConnection("xai", true, async () => {
          throw new Error("private provider response");
        }),
      ).rejects.toThrow(/modello vocale aziendale/);
      expect(JSON.stringify(sink.events)).not.toContain("private provider response");
    } finally {
      installLogger(createLogger({ service: "test", level: "off", sinks: [] }));
    }
  });

  it("asks the company to check a rejected bearer", async () => {
    await expect(
      withVoiceConnection("xai", true, async () => {
        throw new VoiceAccountError("VOICE_KEY_REJECTED", "check the key");
      }),
    ).rejects.toMatchObject({
      code: "VOICE_KEY_REJECTED",
      message: expect.stringContaining("Chiedi all’azienda"),
    });
  });
});
