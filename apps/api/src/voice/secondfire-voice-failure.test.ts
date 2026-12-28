import type { Actor } from "@secondfire/contracts";
import { VOICE_NOT_SENT } from "@secondfire/core";
import { createLogger, createTestSink, installLogger } from "@secondfire/logging";
import { requestLogging } from "@secondfire/logging/hono";
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import type { VoiceDeps } from "../calls/voice.js";
import { mountVoiceHttpRoutes, withVoiceConnection } from "../calls/voice.js";
import { withSpeechCost } from "./operator-cost.js";

afterEach(() => installLogger(createLogger({ service: "rakazo-api", level: "off", sinks: [] })));

const actor = { userId: "user-1", spaceId: "space-1" } as Actor;
const origins = {
  webOrigin: "https://app.example.test",
  apiUrl: "https://api.example.test",
  authUrl: "https://app.example.test",
};

const personalKey = { deployment: false, cred: { provider: "elevenlabs" } };

/**
 * Asks for speech in a call that fails with `error`, before or while the provider is asked;
 * returns the answer and its log.
 */
async function speak(error: Error, { signal, asked }: { signal?: AbortSignal; asked?: boolean }) {
  const sink = createTestSink();
  installLogger(createLogger({ service: "rakazo-api", sinks: [sink] }));
  const connect = () =>
    withVoiceConnection("elevenlabs", false, () => Promise.reject(error), signal);
  const synthesis = { operation: "synthesize" as const, text: "Private words" };
  const failing = vi.fn(() =>
    asked ? withSpeechCost({} as VoiceDeps, actor, personalKey, synthesis, connect) : connect(),
  );
  const deps = {
    prisma: { spaceSettingOverride: { findUnique: failing } },
  } as unknown as VoiceDeps;
  const app = new Hono();
  app.use(requestLogging());
  mountVoiceHttpRoutes(app, deps, async () => actor, origins);
  const response = await app.request("/api/voice/speak", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "Private words", callId: "call-1" }),
    signal,
  });
  const line = sink.events.find(({ message }) => message === "http.request.completed");
  expect(JSON.stringify(sink.events)).not.toMatch(/Private words|call-1|secret text/);
  const { code } = (await response.json()) as { code?: string };
  return { status: response.status, code, line };
}

it("logs which provider failed a call, and why, without any words", async () => {
  expect(await speak(new Error("secret text from the provider"), { asked: true })).toMatchObject({
    status: 502,
    line: expect.objectContaining({
      "voice.provider": "elevenlabs",
      "voice.in_call": true,
      "voice.failure": "Error",
    }),
  });
});

it("answers a provider that cannot be reached as an outage, with the network's reason", async () => {
  const cause = Object.assign(new Error("secret text"), { code: "ECONNRESET" });
  expect(await speak(new TypeError("fetch failed", { cause }), { asked: true })).toMatchObject({
    status: 503,
    line: expect.objectContaining({
      "voice.failure": "VoiceProviderUnavailableError",
      "voice.cause": "ECONNRESET",
    }),
  });
});

it("tells a request the app gave up on from a failure of the voice", async () => {
  const { status, line } = await speak(new Error("aborted"), {
    signal: AbortSignal.abort(),
  });
  expect(status).toBe(502);
  expect(line).toMatchObject({ "voice.failure": "client_gone" });
});

it("says a request can be repeated only when the paid service was never asked", async () => {
  const cause = Object.assign(new Error("reset"), { code: "ECONNRESET" });
  for (const error of [new Error("failed"), new TypeError("fetch failed", { cause })]) {
    expect((await speak(error, { asked: false })).code).toBe(VOICE_NOT_SENT);
    expect((await speak(error, { asked: true })).code).toBeUndefined();
  }
});
