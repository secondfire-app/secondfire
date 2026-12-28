import { i18n } from "@lingui/core";
import catalog from "@secondfire/i18n/secondfire-catalog" with { type: "json" };
import { afterEach, expect, it, vi } from "vitest";
import { startMobileLiveVoiceSession } from "./live-voice-client";

afterEach(() => {
  i18n.loadAndActivate({ locale: "en", messages: {} });
  vi.unstubAllGlobals();
});

it.each([
  ["it", "Accedi di nuovo a ChatGPT nelle impostazioni dei modelli."],
  ["en", "Sign in to ChatGPT again in Models settings."],
])("explains a refused live call in %s", async (locale, expected) => {
  i18n.loadAndActivate({
    locale,
    messages:
      locale === "it"
        ? Object.fromEntries(
            Object.entries(catalog.it).map(([id, { translation }]) => [id, translation]),
          )
        : {},
  });
  const onFallback = vi.fn();
  const error = "ChatGPT didn't accept the sign-in. Sign in with ChatGPT again in Models settings.";
  const socket = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 0,
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null as ((event: { data: unknown }) => void) | null,
    send: vi.fn(),
    close: vi.fn(),
  };
  startMobileLiveVoiceSession(
    {
      botId: "bot",
      callId: "call",
      requestContext: { apiBase: "https://example.test", headers: {} },
      isActive: () => true,
      isMuted: () => false,
      onUpdate: vi.fn(),
      onStarted: vi.fn(),
      onConsentBlocked: vi.fn(),
      onFallback,
      onEnd: vi.fn(),
    },
    {
      loadNative: async () => ({
        start: vi.fn(),
        stop: vi.fn(),
        play: vi.fn(),
        flush: vi.fn(),
        setMuted: vi.fn(),
        addListener: vi.fn(),
      }),
      ensureConsent: async () => undefined,
      requestMicPermission: async () => ({ granted: true }),
      callSoundsEnabled: async () => false,
      createWebSocket: () => socket,
    },
  );
  await vi.waitFor(() => expect(socket.onmessage).toBeTypeOf("function"));
  socket.onmessage?.({ data: JSON.stringify({ type: "closed", error }) });
  expect(onFallback).toHaveBeenCalledWith(expected);
});
