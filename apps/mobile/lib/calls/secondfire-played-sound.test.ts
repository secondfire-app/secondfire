import { flush } from "@secondfire/core/test-async";
import { expect, it, vi } from "vitest";
import type { NativeLiveAudioModule } from "./live-voice-client";
import { startMobileLiveVoiceSession } from "./live-voice-client";

/** A call in progress, with a native player that says what it played if it can. */
async function call(reportsPlayed?: boolean) {
  const on: Record<string, (event?: object) => void> = {};
  const play = vi.fn();
  const native = {
    ...{ reportsPlayed, play, flush: vi.fn(), setMuted: vi.fn() },
    ...{ start: async () => undefined, stop: async () => undefined },
    addListener: (event: string, listener: () => void) => {
      on[event] = listener;
      return { remove: () => delete on[event] };
    },
  } as unknown as NativeLiveAudioModule;
  const sent: { type: string }[] = [];
  const socket = {
    ...{ readyState: 1, bufferedAmount: 0, onopen: null, onerror: null, onclose: null },
    onmessage: null as ((event: { data: unknown }) => void) | null,
    send: (data: string) => sent.push(JSON.parse(data)),
    close: vi.fn(),
  };
  const client = startMobileLiveVoiceSession(
    {
      ...{ botId: "bot", callId: "call", isActive: () => true, isMuted: () => false },
      requestContext: { apiBase: "https://api.secondfire.test", sessionGeneration: 0, headers: {} },
      ...{ onUpdate: vi.fn(), onStarted: vi.fn(), onConsentBlocked: vi.fn() },
      ...{ onFallback: vi.fn(), onEnd: vi.fn() },
    },
    {
      loadNative: async () => native,
      ensureConsent: async () => undefined,
      requestMicPermission: async () => ({ granted: true }),
      callSoundsEnabled: async () => false,
      createWebSocket: () => socket as never,
    },
  );
  await flush();
  const receive = (data: object) => socket.onmessage?.({ data: JSON.stringify(data) });
  receive({ type: "ready", callId: "call", provider: "p" });
  await flush();
  return {
    ...{ client, play, receive, on },
    sound: (...seqs: number[]) => {
      for (const seq of seqs) receive({ type: "audio", payload: "AAEC", seq });
    },
    said: () => sent.filter(({ type }) => type === "played" || type === "end"),
  };
}

it("tells the server what the native player played, also right before hanging up", async () => {
  const { client, play, on, receive, sound, said } = await call(true);
  sound(3, 4);
  expect(play.mock.calls).toEqual([
    ["AAEC", null, 3],
    ["AAEC", null, 4],
  ]);
  on.onPlayed!({ id: 3 });
  receive({ type: "speech_started", seq: 5 });
  // On its way as the player was flushed.
  on.onPlayed!({ id: 4 });
  sound(6, 7);
  on.onPlayed!({ id: 6 });
  client.close();
  expect(said()).toEqual([
    { type: "played", from: 3, to: 3 },
    { type: "played", from: 6, to: 6 },
    { type: "end" },
  ]);
});

it("says nothing with the native player of an older app, which plays as before", async () => {
  const { client, play, on, sound, said } = await call();
  sound(3);
  on.onPlaybackDrained!();
  client.close();
  expect(play.mock.calls).toEqual([["AAEC"]]);
  expect(said()).toEqual([{ type: "end" }]);
});
