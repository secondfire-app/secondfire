import type { AgentRuntime } from "@secondfire/adapter-kit";
import * as adapters from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openPhoneCallRealtime } from "../phone-calls/phone-call-voice.js";
import { createSpeechSummarizer } from "./speech-summary.js";
import type { VoiceDeps } from "./voice.js";
import {
  mountVoiceHttpRoutes,
  prepareVoice,
  transcribeInboundVoice,
  voiceContext,
} from "./voice.js";

const actor: Actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "voice@example.test",
  isDeploymentOwner: false,
};
const voiceOriginEnv = {
  webOrigin: "https://app.example.test",
  apiUrl: "https://api.example.test",
  authUrl: "https://app.example.test",
};

describe("Koala voice classification", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("checks the company switch again before a live call borrows a personal model", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    const prisma = { $queryRaw: async () => [{ enabled: false }] } as unknown as PrismaClient;
    const secretStore = new adapters.EncryptedSecretStore("test-only-encryption-key");
    await expect(
      adapters.resolveModelConnectionKey({ prisma, secretStore }, actor, "example"),
    ).rejects.toMatchObject({ message: "L’azienda ha disattivato i modelli personali." });
  });

  async function fixture(locale = "en", realtimeModel = "") {
    vi.stubEnv("KOALA_PILOT", "1");
    vi.stubEnv("AGENT_RUNTIME", "scripted");
    const secrets = new adapters.EncryptedSecretStore("test-only-encryption-key");
    const secret = await secrets.put("fake-voice-key", voiceContext(actor));
    let level = "riservato";
    const prisma = {
      user: { findUnique: async () => ({ locale }) },
      bot: { findFirst: async () => ({ voiceId: "alloy-test" }) },
      thread: {
        findFirst: async ({ where }: { where: { id: string; spaceId: string } }) => {
          const threads: Record<string, string> = {
            "thread-1": actor.spaceId,
            "other-thread": "other-space",
          };
          const spaceId = threads[where.id];
          return spaceId && spaceId === where.spaceId ? { id: where.id } : null;
        },
      },
      message: {
        findMany: async () => [
          { id: "message-1", blocks: [{ kind: "file", artifactId: "file-1" }] },
        ],
      },
      $queryRaw: async (_query: TemplateStringsArray, artifactIds: string[]) =>
        artifactIds.includes("file-1") ? [{ level }] : [],
      spaceSettingOverride: { findUnique: async () => null },
      userVoicePreference: {
        findFirst: async () => ({
          voiceId: "alloy-test",
          realtimeModel,
          credential: { provider: realtimeModel ? "google" : "scripted", secretId: secret.id },
        }),
      },
      secret: { findFirst: async () => secret },
    } as unknown as PrismaClient;
    const deps: VoiceDeps = { prisma, secrets };
    const app = new Hono();
    mountVoiceHttpRoutes(app, deps, async () => actor, voiceOriginEnv);
    return {
      deps,
      selectModel: (value: string) => {
        realtimeModel = value;
      },
      setLevel: (value: string) => {
        level = value;
      },
      request: (
        operation: "speak" | "transcribe",
        input: Record<string, string | boolean | undefined>,
      ) =>
        app.request(`/api/voice/${operation}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(input),
        }),
    };
  }

  it.each([
    [undefined, 403, "FORBIDDEN"],
    ["other-thread", 404, "NOT_FOUND"],
  ] as const)("refuses voice requests with thread %s", async (threadId, status, kind) => {
    const { deps, request, setLevel } = await fixture();
    setLevel("privato");
    const text = "Ordinary sample reply.";
    const context = threadId ? { threadId } : {};
    const provider = vi.spyOn(adapters, "createVoiceProvider");
    for (const response of [
      await request("speak", { text, ...context }),
      await request("transcribe", { audioBase64: "AAAA", ...context }),
    ]) {
      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toMatchObject({ code: "KOALA_PERMISSION_REFUSED" });
    }
    await expect(prepareVoice(deps, actor, { text, ...context })).rejects.toMatchObject({
      kind,
      code: "KOALA_PERMISSION_REFUSED",
    });
    expect(provider).not.toHaveBeenCalled();
  });

  it.each([
    ["it", "en", "Ciao, questa sarà la mia voce quando leggerò le risposte ad alta voce."],
    [undefined, "en", "Hi, this is how I'll sound when I read replies out loud."],
  ] as const)(
    "speaks only the server sample for Settings locale %s",
    async (locale, savedLocale, sample) => {
      const { deps, request } = await fixture(savedLocale);
      const synthesize = vi.fn(async () => ({
        bytes: new Uint8Array([0]),
        mimeType: "audio/mpeg",
      }));
      const summarize = vi.fn();
      vi.spyOn(adapters, "createVoiceProvider").mockReturnValue({ synthesize } as never);
      deps.speechSummary = { minChars: 1, summarize };
      const input = {
        text: "Client-supplied text.",
        scope: "account" as const,
        locale,
      };
      await expect(prepareVoice(deps, actor, input)).resolves.toEqual({
        ready: true,
        utterances: [sample],
      });
      expect((await request("speak", input)).status).toBe(200);
      expect(synthesize).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ text: sample }),
        expect.anything(),
      );
      expect(summarize).not.toHaveBeenCalled();
    },
  );

  it("keeps the original localized client text when the pilot is disabled", async () => {
    const { deps, request } = await fixture();
    vi.stubEnv("KOALA_PILOT", "0");
    const synthesize = vi.fn(async () => ({ bytes: new Uint8Array([0]), mimeType: "audio/mpeg" }));
    vi.spyOn(adapters, "createVoiceProvider").mockReturnValue({ synthesize } as never);
    const text = "Bonjour, voici ma voix.";
    const input = { text, scope: "account" as const, locale: "fr" };
    await expect(prepareVoice(deps, actor, input)).resolves.toEqual({
      ready: true,
      utterances: [text],
    });
    expect((await request("speak", input)).status).toBe(200);
    expect(synthesize).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ text }),
      expect.anything(),
    );
  });

  it("rejects a switch to an app-only model when the line answers", async () => {
    const { deps, setLevel, selectModel } = await fixture("it", "gemini-live-1");
    setLevel("privato");
    const openRealtimeSession = vi.fn(async () => ({ close: vi.fn() }));
    vi.spyOn(adapters, "createVoiceProvider").mockReturnValue({ openRealtimeSession } as never);
    selectModel("gemini-live-duplex-1");
    await expect(
      openPhoneCallRealtime(
        deps,
        { ...actor, botId: "bot-1", threadId: "thread-1" },
        { instructions: "Example call.", tools: [], onEvent: vi.fn() },
      ),
    ).rejects.toMatchObject({
      code: "PHONE_MODEL_UNAVAILABLE",
      message: expect.stringContaining("Gemini Live Duplex 1"),
    });
    expect(openRealtimeSession).not.toHaveBeenCalled();
  });

  it("refuses voice notes and realtime phone calls for a Riservato thread", async () => {
    const { deps, setLevel } = await fixture("en", "gemini-live-1");
    const transcribe = vi.fn(async () => ({ text: "Example transcript." }));
    const session = { close: vi.fn() };
    const openRealtimeSession = vi.fn(async () => session);
    vi.spyOn(adapters, "createVoiceProvider").mockReturnValue({
      transcribe,
      openRealtimeSession,
    } as never);
    const threadId = "thread-1";
    const note = { threadId, audio: new Uint8Array([0]), mimeType: "audio/ogg" };
    const owner = { ...actor, botId: "bot-1", threadId };
    const call = { instructions: "Example call.", tools: [], onEvent: vi.fn() };
    await expect(transcribeInboundVoice(deps, actor, note)).rejects.toMatchObject({
      code: "KOALA_PERMISSION_REFUSED",
    });
    await expect(
      transcribeInboundVoice(deps, actor, { ...note, threadId: undefined }),
    ).rejects.toMatchObject({ code: "KOALA_PERMISSION_REFUSED" });
    await expect(openPhoneCallRealtime(deps, owner, call)).rejects.toMatchObject({
      code: "KOALA_PERMISSION_REFUSED",
    });
    expect(transcribe).not.toHaveBeenCalled();
    expect(openRealtimeSession).not.toHaveBeenCalled();

    setLevel("privato");
    await expect(transcribeInboundVoice(deps, actor, note)).resolves.toBe("Example transcript.");
    await expect(openPhoneCallRealtime(deps, owner, call)).resolves.toBe(session);
    expect(openRealtimeSession).toHaveBeenCalledWith(
      expect.objectContaining({ model: "gemini-live-1" }),
      expect.anything(),
    );
  });

  it("refuses to synthesize text from a thread with a Riservato attachment", async () => {
    const { request, setLevel } = await fixture();
    const input = { text: "Ordinary sample reply.", threadId: "thread-1", scope: "account" };
    setLevel("privato");
    expect((await request("speak", input)).status).toBe(200);
    setLevel("riservato");
    const response = await request("speak", input);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: "KOALA_PERMISSION_REFUSED" });
  });

  it("refuses to transcribe audio for a thread with a Riservato attachment", async () => {
    const { request, setLevel } = await fixture();
    const input = { audioBase64: "AAAA", threadId: "thread-1" };
    setLevel("privato");
    expect((await request("transcribe", input)).status).toBe(200);
    setLevel("riservato");
    const response = await request("transcribe", input);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: "KOALA_PERMISSION_REFUSED" });
  });

  it("checks the summary’s originating thread even when the same text is cached", async () => {
    const { deps, setLevel } = await fixture();
    const run = vi.fn(async function* () {
      yield { type: "done" as const, text: "Sample summary." };
    });
    const runtime = {
      describe: () => ({ capabilities: { compaction: true } }),
      run,
    } as unknown as AgentRuntime;
    const summarize = createSpeechSummarizer({
      prisma: deps.prisma,
      runtime,
      resolveModel: async () => ({ provider: "openai", id: "test-model", billing: "subscription" }),
    });
    const input = {
      text: "Ordinary sample reply. ".repeat(30),
      botId: "bot-1",
      threadId: "thread-1",
    };
    deps.speechSummary = { summarize, minChars: 600 };
    setLevel("privato");
    await expect(prepareVoice(deps, actor, input)).resolves.toEqual({
      ready: true,
      utterances: ["Sample summary."],
    });
    setLevel("riservato");
    await expect(prepareVoice(deps, actor, input)).rejects.toMatchObject({
      code: "KOALA_PERMISSION_REFUSED",
    });
    expect(run).toHaveBeenCalledTimes(1);
  });
});
