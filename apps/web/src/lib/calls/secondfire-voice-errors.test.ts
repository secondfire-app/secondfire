import { i18n } from "@lingui/core";
import catalog from "@secondfire/i18n/secondfire-catalog" with { type: "json" };
import { afterEach, expect, it, vi } from "vitest";
import { startLiveVoiceSession } from "./live-voice-client.js";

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
  vi.stubGlobal("window", { location: new URL("https://example.test") });
  vi.stubGlobal("navigator", {
    language: "en",
    mediaDevices: { getUserMedia: () => new Promise(() => {}) },
  });
  let refuse!: () => void;
  vi.stubGlobal(
    "WebSocket",
    class {
      static OPEN = 1;
      readyState = 1;
      onmessage?: (event: { data: string }) => void;
      constructor() {
        refuse = () => this.onmessage?.({ data: JSON.stringify({ type: "closed", error }) });
      }
      send() {}
      close() {}
    },
  );
  startLiveVoiceSession({
    botId: "bot",
    callId: "call",
    isActive: () => true,
    isMuted: () => false,
    onUpdate: vi.fn(),
    onFallback,
    onEnd: vi.fn(),
  });
  refuse();
  expect(onFallback).toHaveBeenCalledWith(expected);
});
