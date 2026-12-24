import type { Actor } from "@rakazo/contracts";
import { createLogger, createTestSink, installLogger } from "@rakazo/logging";
import { requestLogging } from "@rakazo/logging/hono";
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import type { VoiceDeps } from "../calls/voice.js";
import { mountVoiceHttpRoutes, withVoiceConnection } from "../calls/voice.js";

afterEach(() => installLogger(createLogger({ service: "rakazo-api", level: "off", sinks: [] })));

const origins = {
  webOrigin: "https://app.example.test",
  apiUrl: "https://api.example.test",
  authUrl: "https://app.example.test",
};

/** Asks for speech in a call while the provider fails with `error`; returns the answer and its log. */
async function speak(error: Error, signal?: AbortSignal) {
  const sink = createTestSink();
  installLogger(createLogger({ service: "rakazo-api", sinks: [sink] }));
  const failing = vi.fn(() =>
    withVoiceConnection("elevenlabs", false, () => Promise.reject(error), signal),
  );
  const deps = {
    prisma: { spaceSettingOverride: { findUnique: failing } },
  } as unknown as VoiceDeps;
  const app = new Hono();
  app.use(requestLogging());
  const actor = { userId: "user-1", spaceId: "space-1" } as Actor;
  mountVoiceHttpRoutes(app, deps, async () => actor, origins);
  const response = await app.request("/api/voice/speak", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "Private words", callId: "call-1" }),
    signal,
  });
  const line = sink.events.find(({ message }) => message === "http.request.completed");
  expect(JSON.stringify(sink.events)).not.toMatch(/Private words|call-1|secret text/);
  return { status: response.status, line };
}

it("logs which provider failed a call, and why, without any words", async () => {
  expect(await speak(new Error("secret text from the provider"))).toEqual({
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
  expect(await speak(new TypeError("fetch failed", { cause }))).toEqual({
    status: 503,
    line: expect.objectContaining({
      "voice.failure": "VoiceProviderUnavailableError",
      "voice.cause": "ECONNRESET",
    }),
  });
});

it("tells a request the app gave up on from a failure of the voice", async () => {
  const { status, line } = await speak(new Error("aborted"), AbortSignal.abort());
  expect(status).toBe(502);
  expect(line).toMatchObject({ "voice.failure": "client_gone" });
});
