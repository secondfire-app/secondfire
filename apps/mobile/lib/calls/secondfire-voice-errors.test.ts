import { i18n } from "@lingui/core";
import catalog from "@secondfire/i18n/secondfire-catalog" with { type: "json" };
import { afterEach, expect, it, vi } from "vitest";
import { startMobileLiveVoiceSession } from "./live-voice-client";

afterEach(() => {
  i18n.loadAndActivate({ locale: "en", messages: {} });
  vi.unstubAllGlobals();
});

const signIn = "ChatGPT didn't accept the sign-in. Sign in with ChatGPT again in Models settings.";
const stop = "Could not confirm Stop. Check the chat and press Stop again.";
const reserved = "Un documento riservato resta nell’azienda.";
const turns = "La voce continua non è disponibile. La chiamata continua a turni.";
const key = "OpenAI rejected that key. Check the key and that it has speech permissions.";
const unknown = "A new reason from the server.";

it.each([
  ["it", signIn, "Accedi di nuovo a ChatGPT nelle impostazioni dei modelli."],
  ["en", signIn, "Sign in to ChatGPT again in Models settings."],
  ["it", stop, "Stop non confermato. Controlla la chat e premi di nuovo Stop."],
  ["en", stop, stop],
  ["it", reserved, reserved],
  ["it", turns, turns],
  [
    "it",
    key,
    "OpenAI ha rifiutato la chiave. Controlla che sia corretta e che consenta di usare la voce.",
  ],
  ["en", key, key],
  ["it", unknown, unknown],
  ["en", unknown, unknown],
])("reports %s live call notice: %s", async (locale, error, expected) => {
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
