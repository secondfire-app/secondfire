import { flush } from "@secondfire/core/test-async";
import { afterEach, expect, it, vi } from "vitest";
import { startLiveVoiceSession } from "./live-voice-client.js";

afterEach(() => vi.unstubAllGlobals());

const PAYLOAD = btoa("\0".repeat(480));

/** A call in progress, with a player that ends each chunk when the test says so. */
async function call() {
  const nodes: { onended?: () => void; stop: () => void }[] = [];
  const part = () => ({ connect() {}, disconnect() {}, gain: { value: 1 } });
  vi.stubGlobal("window", { location: new URL("https://example.test") });
  vi.stubGlobal("navigator", {
    language: "en-US",
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
  });
  vi.stubGlobal(
    "AudioContext",
    class {
      sampleRate = 24_000;
      currentTime = 0;
      destination = {};
      createScriptProcessor = part;
      createMediaStreamSource = part;
      createGain = part;
      createBuffer = (_: number, length: number) => ({
        duration: length / 24_000,
        getChannelData: () => new Float32Array(length),
      });
      createBufferSource() {
        const node = {
          ...{ ...part(), playbackRate: { value: 1 }, start() {} },
          onended: undefined as (() => void) | undefined,
          // A browser says that a node ended also when it was stopped.
          stop: () => node.onended?.(),
        };
        nodes.push(node);
        return node;
      }
      async close() {}
    },
  );
  const sent: { type: string }[] = [];
  let receive!: (data: object) => void;
  vi.stubGlobal(
    "WebSocket",
    class {
      readyState = 1;
      onmessage?: (event: { data: string }) => void;
      constructor() {
        receive = (data) => this.onmessage?.({ data: JSON.stringify(data) });
      }
      send = (data: string) => sent.push(JSON.parse(data));
      close() {}
    },
  );
  const client = startLiveVoiceSession({
    ...{ botId: "bot", callId: "call", isActive: () => true, isMuted: () => false },
    ...{ onUpdate: vi.fn(), onFallback: vi.fn(), onEnd: vi.fn() },
  });
  receive({ type: "ready", callId: "call", provider: "p" });
  await flush();
  return {
    client,
    receive,
    sound: (...seqs: number[]) => {
      for (const seq of seqs) receive({ type: "audio", payload: PAYLOAD, seq });
    },
    ends: (chunk: number) => nodes[chunk]!.onended?.(),
    said: () => sent.filter(({ type }) => type === "played" || type === "end"),
  };
}

it("tells the server what it played, once it has nothing left", async () => {
  const { client, sound, ends, said } = await call();
  sound(3, 4);
  expect(said()).toEqual([]);
  ends(0);
  ends(1);
  const all = { type: "played", from: 3, to: 4 };
  expect(said()).toEqual([all]);
  client.close();
  expect(said()).toEqual([all, { type: "end" }]);
});

it("tells only what was played before they hang up or cut in", async () => {
  const { client, receive, sound, ends, said } = await call();
  sound(3, 4);
  ends(0);
  receive({ type: "speech_started", seq: 5 });
  sound(6, 7);
  ends(2);
  client.close();
  expect(said()).toEqual([
    { type: "played", from: 3, to: 3 },
    { type: "played", from: 6, to: 6 },
    { type: "end" },
  ]);
});
