import { once } from "node:events";
import type { Server } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createRouterClient } from "@orpc/server";
import {
  companyVoiceChoices,
  MAX_TRANSCRIBE_BYTES,
  runRuntimeEnvFromProcess,
  serializeModelSecret,
  serializeOpenAiCompatibleVoiceSecret,
} from "@rakazo/adapters";
import { testCompanyModelRow } from "@rakazo/adapters/koala-access-executor-test-support";
import type { Actor } from "@rakazo/contracts";
import { createLogger, createTestSink, installLogger } from "@rakazo/logging";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VoiceDeps } from "./calls/voice.js";
import {
  MAX_TRANSCRIBE_REQUEST_BYTES,
  mountVoiceHttpRoutes,
  toVoiceStatus,
  transcribeVoice,
  voiceCredentialPlaintext,
} from "./calls/voice.js";
import { loadEnv } from "./env.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const actor = { userId: "dictation-user", spaceId: "dictation-space" } as Actor;
const baseEnv = { NODE_ENV: "test", DATABASE_URL: "postgres://unused/unused" };
const unavailable = "Transcription is temporarily unavailable. Try again shortly.";

describe("installation transcription startup validation", () => {
  for (const [name, load] of [
    ["API", loadEnv],
    ["worker", runRuntimeEnvFromProcess],
  ] as const) {
    it(`${name} leaves the feature absent without its URL`, () => {
      expect(load(baseEnv)).not.toHaveProperty("defaultTranscription");
      expect(load({ ...baseEnv, KOALA_DEFAULT_TRANSCRIPTION_URL: " " })).toEqual(load(baseEnv));
    });
    it(`${name} accepts a local server without the private-endpoint escape`, () => {
      expect(
        load({
          ...baseEnv,
          KOALA_DEFAULT_TRANSCRIPTION_URL: " http://127.0.0.1:8989/ ",
          KOALA_DEFAULT_TRANSCRIPTION_MODEL: " whisper-1 ",
        }),
      ).toMatchObject({
        mcpAllowPrivateEndpoint: false,
        defaultTranscription: { baseUrl: "http://127.0.0.1:8989/v1", model: "whisper-1" },
      });
    });
    it.each([
      "bad",
      "file:///tmp/voice",
      "http://user:pass@localhost",
      "http://localhost/?key=x",
      "http://localhost/#part",
      "http://169.254.169.254",
    ])(`${name} refuses invalid URL %s`, (url) => {
      expect(() => load({ ...baseEnv, KOALA_DEFAULT_TRANSCRIPTION_URL: url })).toThrow(
        "KOALA_DEFAULT_TRANSCRIPTION_URL",
      );
    });
    it.each(["bad model", "a".repeat(201), "model\nname"])(
      `${name} refuses invalid model %s`,
      (model) => {
        expect(() =>
          load({
            ...baseEnv,
            KOALA_DEFAULT_TRANSCRIPTION_URL: "http://localhost:8989",
            KOALA_DEFAULT_TRANSCRIPTION_MODEL: model,
          }),
        ).toThrow("KOALA_DEFAULT_TRANSCRIPTION_MODEL");
      },
    );
    it(`${name} rejects a model without its server URL`, () => {
      expect(() => load({ ...baseEnv, KOALA_DEFAULT_TRANSCRIPTION_MODEL: "whisper-1" })).toThrow(
        "KOALA_DEFAULT_TRANSCRIPTION_URL",
      );
    });
  }
});

describe("installation dictation through the real self-hosted adapter", () => {
  let server: Server;
  let url: string;
  let response: "ok" | "error" | "stall" | "invalid" | "redirect";
  let notifyRequest: (() => void) | undefined;
  const requests: { path: string; form: FormData; authorization?: string }[] = [];

  beforeEach(async () => {
    vi.stubEnv("RAKAZO_LOOPBACK_HOST", "");
    vi.stubEnv("RAKAZO_OPENAI_COMPAT_ALLOW_PUBLIC", "1");
    response = "ok";
    requests.length = 0;
    notifyRequest = undefined;
    server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const form = await new Request(`http://localhost${req.url}`, {
        method: "POST",
        headers: { "content-type": req.headers["content-type"]! },
        body: Buffer.concat(chunks),
      }).formData();
      requests.push({ path: req.url!, form, authorization: req.headers.authorization });
      notifyRequest?.();
      if (response === "stall" && !req.url?.startsWith("/company/")) {
        return;
      }
      if (response === "redirect") {
        res.writeHead(307, { location: `${url}/elsewhere/v1/audio/transcriptions` });
        res.end();
        return;
      }
      res.writeHead(response === "error" ? 500 : 200, { "content-type": "application/json" });
      res.end(
        response === "error"
          ? JSON.stringify({ detail: `internal-only failure at ${url}/private-model` })
          : response === "invalid"
            ? "not-json"
            : JSON.stringify({ text: "  parole inventate  " }),
      );
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    installLogger(createLogger({ service: "test", level: "off", sinks: [] }));
  });

  function deps(
    options: { provider?: string; fallback?: boolean; private?: boolean } = {},
  ): VoiceDeps {
    const provider = options.provider;
    return {
      env: loadEnv({
        ...baseEnv,
        MCP_ALLOW_PRIVATE_ENDPOINT: String(options.private ?? false),
        ...(options.fallback === false
          ? {}
          : {
              KOALA_DEFAULT_TRANSCRIPTION_URL: url,
              KOALA_DEFAULT_TRANSCRIPTION_MODEL: "test-whisper",
            }),
      }),
      prisma: {
        $executeRaw: vi.fn(async () => 1),
        spaceSettingOverride: { findUnique: vi.fn().mockResolvedValue(null) },
        userVoicePreference: {
          findFirst: vi.fn().mockResolvedValue(
            provider
              ? {
                  isDefault: true,
                  voiceId: "",
                  speechModel: null,
                  credential: {
                    id: "personal",
                    provider,
                    secretId: "personal-secret",
                    userId: actor.userId,
                  },
                }
              : null,
          ),
        },
        secret: {
          findFirst: vi.fn().mockResolvedValue({ id: "personal-secret", ciphertext: "fake" }),
        },
      },
      secrets: {
        load: vi.fn(async () =>
          provider === "openai-compatible"
            ? serializeOpenAiCompatibleVoiceSecret(
                { baseUrl: `${url}/personal`, sttModel: "personal-whisper" },
                undefined,
                { allowPrivate: true },
              )
            : "invented-key",
        ),
      },
    } as unknown as VoiceDeps;
  }

  async function companyTranscription(subject: Actor) {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "");
    const dependencies = deps({ private: true });
    const model = { provider: "openai-compatible", modelId: "company-whisper" };
    Object.assign(dependencies.prisma, {
      aiDataConsent: { findFirst: vi.fn().mockResolvedValue({ recipientKey: "allowed" }) },
      organizationModelConnection: testCompanyModelRow(subject, model),
    });
    const [grant] = await companyVoiceChoices(dependencies.prisma, subject, model.provider);
    if (!grant) throw new Error("Concessione vocale assente nel banco");
    vi.mocked(dependencies.prisma.userVoicePreference.findFirst).mockResolvedValue({
      credential: { provider: model.provider, koalaVoiceModel: grant.id },
      isDefault: true,
      voiceId: "",
    } as never);
    vi.mocked(dependencies.secrets.load).mockResolvedValue(
      serializeModelSecret({
        kind: "openai_compatible",
        baseUrl: `${url}/company/v1`,
        enabledModelIds: [model.modelId],
      }),
    );
    return dependencies;
  }

  function appFor(dependencies = deps(), authenticated: boolean | Actor = true) {
    const app = new Hono();
    mountVoiceHttpRoutes(
      app,
      dependencies,
      async () => (authenticated === true ? actor : authenticated || null),
      {
        webOrigin: "http://localhost:55543",
        apiUrl: "http://localhost:55542",
        authUrl: "http://localhost:55542",
      },
    );
    return app;
  }
  function transcribe(app = appFor(), extra: Record<string, unknown> = {}, signal?: AbortSignal) {
    return app.request("/api/voice/transcribe", {
      method: "POST",
      signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        audioBase64: "AQID",
        mimeType: "audio/webm",
        language: "it-IT",
        ...extra,
      }),
    });
  }

  it.each([undefined, "cartesia"])(
    "uses the installation server when personal provider is %s",
    async (provider) => {
      const result = await transcribe(appFor(deps({ provider })));
      expect(result.status).toBe(200);
      expect(await result.json()).toEqual({ text: "parole inventate" });
      expect(requests).toHaveLength(1);
      const request = requests[0]!;
      expect(request.path).toBe("/v1/audio/transcriptions");
      expect(request.authorization).toBeUndefined();
      expect(request.form.get("model")).toBe("test-whisper");
      expect(request.form.get("response_format")).toBe("json");
      expect(request.form.get("language")).toBe("it");
      const file = request.form.get("file") as File;
      expect(file.type).toBe("audio/webm");
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    },
  );

  it("prefers the granted company transcription model even without a speech voice", async () => {
    const result = await transcribe(appFor(await companyTranscription(actor)));
    expect(result.status).toBe(200);
    expect(requests.map((request) => request.path)).toEqual(["/company/v1/audio/transcriptions"]);
    expect(requests[0]!.form.get("model")).toBe("company-whisper");
  });

  it("does not grant private access to a user's settings or saved personal endpoint", async () => {
    expect(() =>
      voiceCredentialPlaintext({
        provider: "openai-compatible",
        plaintext: "",
        baseUrl: url,
        allowPrivateEndpoint: false,
      }),
    ).toThrow("MCP_ALLOW_PRIVATE_ENDPOINT");
    const dependencies = deps({ provider: "openai-compatible" });
    const result = await transcribe(appFor(dependencies));
    expect(result.status).toBe(200);
    expect(requests.map((request) => request.path)).toEqual(["/v1/audio/transcriptions"]);
    expect(dependencies.secrets.load).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 409],
    ["cartesia", 409],
  ] as const)(
    "reports no configured voice when there is no installation service or granted model (%s)",
    async (provider, status) => {
      const result = await transcribe(appFor(deps({ provider, fallback: false })));
      expect(result.status).toBe(status);
      expect(requests).toHaveLength(0);
    },
  );

  it("rejects a missing session before contacting the server", async () => {
    expect((await transcribe(appFor(deps(), false))).status).toBe(401);
    expect(requests).toHaveLength(0);
  });

  it.each([0, MAX_TRANSCRIBE_BYTES + 1])("rejects decoded audio of %i bytes", async (size) => {
    const result = await transcribe(appFor(), {
      audioBase64: Buffer.alloc(size).toString("base64"),
    });
    expect(result.status).toBe(400);
    expect(requests).toHaveLength(0);
  });

  it("keeps the HTTP body limit with the fallback active", async () => {
    const result = await appFor().request("/api/voice/transcribe", {
      method: "POST",
      headers: { "content-length": String(MAX_TRANSCRIBE_REQUEST_BYTES + 1) },
      body: "{}",
    });
    expect(result.status).toBe(413);
    expect(requests).toHaveLength(0);
  });

  it("keeps calls and speech on the user's provider", async () => {
    const app = appFor();
    expect((await transcribe(app, { purpose: "call" })).status).toBe(409);
    expect(
      (
        await app.request("/api/voice/speak", {
          method: "POST",
          body: JSON.stringify({ text: "ciao" }),
        })
      ).status,
    ).toBe(409);
    expect(requests).toHaveLength(0);
  });

  it("exposes dictation availability without changing call readiness or exposing the URL", () => {
    expect(toVoiceStatus(null, deps().env?.defaultTranscription)).toEqual({
      configured: false,
      ready: false,
      transcribe: false,
      provider: null,
      voiceId: "",
      dictationTranscribe: true,
    });
  });

  it("returns the dictation capability through authenticated voice status RPC", async () => {
    const router = createRouter(deps() as unknown as RouterDeps);
    const signedIn = createRouterClient(router, { context: { actor } });
    const status = await signedIn.voice.status();
    expect(status).toMatchObject({ dictationTranscribe: true, ready: false, transcribe: false });
    expect(JSON.stringify(status)).not.toContain(url);
    const anonymous = createRouterClient(router, { context: { actor: null } });
    await expect(anonymous.voice.status()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it.each(["person", "installation"] as const)(
    "limits concurrent fallback requests per %s and releases cancellations",
    async (limit) => {
      response = "stall";
      const people = limit === "person" ? [actor] : [actor, { ...actor, userId: "second-user" }];
      const controllers = people.map(() => new AbortController());
      const active = people.map((person, index) =>
        transcribe(appFor(deps(), person), {}, controllers[index]!.signal),
      );
      let rejected: Promise<Response> | undefined;
      const extra = new AbortController();
      try {
        await vi.waitFor(() => expect(requests).toHaveLength(people.length));
        const reachedServer = new Promise<undefined>((resolve) => {
          notifyRequest = () => resolve(undefined);
        });
        const person =
          limit === "person"
            ? { ...actor, spaceId: "another-space" }
            : { ...actor, userId: "third-user" };
        rejected = Promise.resolve(transcribe(appFor(deps(), person), {}, extra.signal));
        const result = await Promise.race([rejected, reachedServer]);
        expect(result?.status).toBe(429);
        expect(await result?.json()).toEqual({
          code: "DEFAULT_TRANSCRIPTION_BUSY",
          error: "Still transcribing. Try again shortly.",
        });
        expect(requests).toHaveLength(people.length);
      } finally {
        for (const controller of controllers) controller.abort();
        extra.abort();
        await Promise.allSettled([...active, ...(rejected ? [rejected] : [])]);
      }
      response = "ok";
      expect((await transcribe()).status).toBe(200);
    },
  );

  it("keeps company transcription separate while both installation slots are occupied", async () => {
    response = "stall";
    const controllers = [new AbortController(), new AbortController()];
    const active = controllers.map((controller, index) =>
      transcribe(appFor(deps(), { ...actor, userId: `user-${index}` }), {}, controller.signal),
    );
    try {
      await vi.waitFor(() => expect(requests).toHaveLength(2));
      const subject = { ...actor, userId: "user-0" };
      const personal = deps({ provider: "openai-compatible", private: true });
      const held = await transcribe(appFor(personal, subject));
      expect(held.status).toBe(429);
      expect(personal.secrets.load).not.toHaveBeenCalled();
      expect(requests).toHaveLength(2);
      const result = await transcribe(appFor(await companyTranscription(subject), subject));
      expect(result.status).toBe(200);
      expect(requests.at(-1)?.path).toBe("/company/v1/audio/transcriptions");
      expect(requests.at(-1)?.form.get("model")).toBe("company-whisper");
    } finally {
      for (const controller of controllers) controller.abort();
      await Promise.allSettled(active);
    }
  });

  it("releases successful and failed fallback requests", async () => {
    response = "error";
    expect((await transcribe()).status).toBe(503);
    response = "ok";
    expect((await transcribe()).status).toBe(200);
    expect((await transcribe()).status).toBe(200);
  });

  it("logs only the error kind and HTTP status", async () => {
    const sink = createTestSink();
    installLogger(createLogger({ service: "test", level: "warn", sinks: [sink] }));
    response = "error";
    await transcribe();
    expect(
      sink.events.find((event) => event.message === "default transcription failed"),
    ).toMatchObject({ reason: "VoiceProviderUnavailableError", status: 500 });
    expect(JSON.stringify(sink.events)).not.toContain("internal-only failure");
    expect(JSON.stringify(sink.events)).not.toContain(url);
  });

  it("rethrows a client cancellation without logging a server failure", async () => {
    const sink = createTestSink();
    installLogger(createLogger({ service: "test", level: "warn", sinks: [sink] }));
    response = "stall";
    const controller = new AbortController();
    const pending = transcribeVoice(deps(), actor, {
      audio: new Uint8Array([1, 2, 3]),
      mimeType: "audio/webm",
      signal: controller.signal,
    });
    const caught = pending.catch((error: unknown) => error);
    try {
      await vi.waitFor(() => expect(requests).toHaveLength(1));
    } finally {
      controller.abort();
    }
    expect(await caught).toMatchObject({ name: "AbortError" });
    expect(sink.events).toEqual([]);
  });

  it("does not report cancelled HTTP requests as installation failures", async () => {
    const sink = createTestSink();
    installLogger(createLogger({ service: "test", level: "warn", sinks: [sink] }));
    response = "stall";
    const controller = new AbortController();
    const pending = transcribe(appFor(), {}, controller.signal);
    try {
      await vi.waitFor(() => expect(requests).toHaveLength(1));
    } finally {
      controller.abort();
    }
    expect((await pending).status).toBe(499);
    expect(sink.events).toEqual([]);
  });

  it.each(["error", "invalid", "redirect", "stall", "offline"] as const)(
    "hides installation details on %s",
    async (failure) => {
      const sink = createTestSink();
      installLogger(createLogger({ service: "test", level: "warn", sinks: [sink] }));
      if (failure === "offline")
        await new Promise<void>((resolve) => server.close(() => resolve()));
      else response = failure;
      if (failure === "stall") {
        const timeout = AbortSignal.timeout.bind(AbortSignal);
        vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) =>
          timeout(ms === 60_000 ? 100 : ms),
        );
      }
      const result = await transcribe();
      expect(result.status).toBe(503);
      expect(await result.json()).toEqual({
        error: unavailable,
        code: "DEFAULT_TRANSCRIPTION_UNAVAILABLE",
      });
      expect(sink.events.some((record) => record.message === "default transcription failed")).toBe(
        true,
      );
      expect(JSON.stringify(sink.events)).not.toContain("internal-only failure");
      if (failure === "redirect") expect(requests).toHaveLength(1);
    },
  );
});
