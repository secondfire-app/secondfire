import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  AdapterContext,
  RealtimeVoiceEvent,
  RealtimeVoiceSession,
} from "@secondfire/adapter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { WebSocketServer } from "ws";
import { LIVE_VOICE_TOOLS } from "../calls/live-voice.tool-definition.js";
import { openOpenAIRealtimeSession } from "../providers/voice/openai/openai-realtime.js";
import { openXaiRealtimeSession } from "../providers/voice/xai/xai-realtime.js";

const context = {
  operationId: "op",
  traceId: "trace",
  spaceId: "space",
  userId: "user",
  signal: new AbortController().signal,
} as AdapterContext;

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

describe.each([
  ["OpenAI Realtime", openOpenAIRealtimeSession],
  ["xAI", openXaiRealtimeSession],
])("%s", (_name, open) => {
  async function call(tools = LIVE_VOICE_TOOLS) {
    const http = createServer();
    const wss = new WebSocketServer({ server: http });
    const received: string[] = [];
    let lastId: string | undefined;
    let service: WebSocket | undefined;
    wss.on("connection", (ws) => {
      service = ws;
      ws.on("message", (raw) => {
        const { type, event_id } = JSON.parse(raw.toString());
        if (type === "response.create") lastId = event_id;
        received.push(type);
        if (type === "session.update") ws.send(JSON.stringify({ type: "session.updated" }));
      });
    });
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const events: RealtimeVoiceEvent[] = [];
    const captions: string[] = [];
    const session: RealtimeVoiceSession = await open(
      {
        apiKey: "test",
        instructions: "",
        tools,
        onEvent: (event) => events.push(event),
        onCaption: (_speaker, text) => captions.push(text),
      },
      context,
      { url: `ws://127.0.0.1:${(http.address() as AddressInfo).port}/v1/realtime` },
    );
    closers.push(() => {
      void session.close();
      wss.close();
      http.close();
    });
    const send = (event: object) => service!.send(JSON.stringify(event));
    return {
      session,
      send,
      events,
      captions,
      id: () => lastId,
      replies: () => received.filter((type) => type === "response.create").length,
      /** Everything sent before has been handled. */
      caughtUp: async () => {
        const mark = `mark-${events.length}`;
        const type = "conversation.item.input_audio_transcription.completed";
        send({ type, transcript: mark });
        await vi.waitFor(() => expect(JSON.stringify(events)).toContain(mark));
        events.splice(
          events.findIndex((event) => event.type === "transcript" && event.text === mark),
          1,
        );
      },
      sound: (delta: string) => send({ type: "response.output_audio.delta", delta }),
      begin: (text: string) => {
        send({ type: "response.created", response: { id: "reply" } });
        send({ type: "response.output_audio.delta", delta: "AAAA" });
        send({ type: "response.output_audio_transcript.delta", delta: text });
        send({ type: "response.output_audio_transcript.done", transcript: text });
      },
      end: (tool?: string) =>
        send({
          type: "response.done",
          response: {
            id: "reply",
            status: "completed",
            output: tool
              ? [{ type: "function_call", call_id: "t", name: tool, arguments: "{}" }]
              : [],
          },
        }),
    };
  }

  it.each(["invalid_request_error"])(
    "ignores untagged %s before a successful result",
    async (code) => {
      const c = await call([
        { name: "confirm_time", description: "confirm", parameters: { type: "object" } },
      ]);
      c.session.toolResult("time", "booked", true);
      await c.caughtUp();
      c.send({ type: "error", error: { code } });
      c.begin("Booked");
      c.end();
      await c.caughtUp();
      expect(c.replies()).toBe(1);
    },
  );
  it("retries a rejected result once and never after speech begins", async () => {
    const c = await call([
      { name: "confirm_time", description: "confirm", parameters: { type: "object" } },
    ]);
    const error = () =>
      c.send({ type: "error", error: { code: "invalid_request_error", event_id: c.id() } });
    c.session.toolResult("time", "booked", true);
    c.send({ type: "error", error: { event_id: "other", code: "invalid_request_error" } });
    await c.caughtUp();
    expect(c.replies()).toBe(1);
    error();
    await vi.waitFor(() => expect(c.replies()).toBe(2));
    error();
    await c.caughtUp();
    expect(c.replies()).toBe(2);
    c.session.toolResult("next", "booked", true);
    c.begin("Booked");
    error();
    c.end();
    await c.caughtUp();
    expect(c.replies()).toBe(3);
  });
  it("keeps the result retry when the waiting line has not started yet", async () => {
    const c = await call([
      { name: "confirm_time", description: "confirm", parameters: { type: "object" } },
    ]);
    c.session.instruct("Please wait");
    c.session.toolResult("time", "booked", true);
    c.begin("One moment");
    c.end();
    await vi.waitFor(() => expect(c.replies()).toBe(2));
    c.send({ type: "error", error: { code: "invalid_request_error", event_id: c.id() } });
    await vi.waitFor(() => expect(c.replies()).toBe(3));
  });
  it("releases a phone outcome after a rejected instruction", async () => {
    const c = await call([
      { name: "confirm_time", description: "confirm", parameters: { type: "object" } },
    ]);
    c.session.instruct("Please wait");
    c.session.toolResult("time", "booked", true);
    await c.caughtUp();
    c.send({ type: "error", error: { code: "invalid_request_error", event_id: c.id() } });
    await vi.waitFor(() => expect(c.replies()).toBe(2));
  });
  it("queues a phone result until the waiting line finishes", async () => {
    const c = await call([
      { name: "confirm_time", description: "confirm", parameters: { type: "object" } },
    ]);
    c.session.instruct("Please wait");
    c.begin("One moment");
    await c.caughtUp();
    c.session.toolResult("time", "booked", true);
    await c.caughtUp();
    expect(c.replies()).toBe(1);
    c.end();
    await vi.waitFor(() => expect(c.replies()).toBe(2));
  });
  it("drops what the voice said ahead of asking the bot", async () => {
    const c = await call();
    c.begin("I have no access.");
    c.end("ask_bot");
    await c.caughtUp();
    expect(c.events).toMatchObject([{ type: "tool_call", name: "ask_bot" }]);
    expect(c.captions).toEqual([]);
  });

  it("plays a reply of its own once it is complete", async () => {
    const c = await call();
    c.begin("Hi there!");
    await c.caughtUp();
    expect(c.events).toEqual([]);
    c.end();
    await c.caughtUp();
    expect(c.events.map(({ type }) => type)).toEqual(["audio", "transcript"]);
  });

  it("says the bot's answer after a reply under way, and not that outdated reply", async () => {
    const c = await call();
    c.begin("I see nothing yet.");
    await c.caughtUp();
    c.session.toolResult("t", "Two leads.", true);
    c.session.instruct("Another result.");
    await c.caughtUp();
    expect(c.replies()).toBe(0);
    c.end();
    await vi.waitFor(() => expect(c.replies()).toBe(1));
    expect(c.events).toEqual([]);
  });

  it("never plays a reply too long to hold, and plays the next one", async () => {
    const c = await call();
    c.begin("Hi there!");
    const delta = "A".repeat(4_000_000);
    for (let i = 0; i < 5; i += 1) c.sound(delta);
    c.end();
    c.begin("Hello again!");
    c.end();
    await c.caughtUp();
    expect(
      c.events.map((event) => (event.type === "audio" ? event.payload.length : event.type)),
    ).toEqual([4, "transcript"]);
  });

  // SECONDFIRE: call-order
  it("tells that a line's sound is complete, with the reply that has it", async () => {
    const c = await call();
    const done = { type: "response.output_audio.done", item_id: "line" };
    c.begin("I have no access.");
    c.send(done);
    c.end("ask_bot");
    c.begin("Hi there!");
    c.send(done);
    await c.caughtUp();
    expect(c.events.map(({ type }) => type)).toEqual(["tool_call"]);
    c.end();
    await c.caughtUp();
    expect(c.events.at(-1)).toEqual({ type: "audio_done", itemId: "line" });
    expect(c.events.filter(({ type }) => type === "audio_done")).toHaveLength(1);
  });

  it("does not hold a phone line, which has no bot to ask", async () => {
    const c = await call(LIVE_VOICE_TOOLS.filter(({ name }) => name !== "ask_bot"));
    c.begin("Hello?");
    await c.caughtUp();
    expect(c.events.map(({ type }) => type)).toEqual(["audio", "transcript"]);
  });
});

it("releases the calendar result after the Gemini waiting turn", async () => {
  const { openGoogleRealtimeSession } = await import(
    "../providers/voice/google/google-realtime.js"
  );
  const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const received: string[] = [];
  let service: WebSocket | undefined;
  server.on("connection", (ws) => {
    service = ws;
    ws.on("message", (raw) => {
      const message = JSON.parse(raw.toString());
      received.push(Object.keys(message)[0]!);
      if (message.setup) ws.send(JSON.stringify({ setupComplete: {} }));
    });
  });
  closers.push(() => {
    service?.terminate();
    server.close();
  });
  const events: RealtimeVoiceEvent[] = [];
  const session = await openGoogleRealtimeSession(
    {
      apiKey: "test",
      instructions: "",
      tools: [{ name: "confirm_time", description: "confirm", parameters: { type: "object" } }],
      onEvent: (e) => events.push(e),
    },
    context,
    { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws` },
  );
  const send = (data: object) => service!.send(JSON.stringify(data));
  send({ toolCall: { functionCalls: [{ id: "time", name: "confirm_time" }] } });
  await vi.waitFor(() => expect(events.some((e) => e.type === "tool_call")).toBe(true));
  session.instruct("Please wait");
  session.toolResult("time", "booked", true);
  session.appendAudio(Buffer.alloc(160).toString("base64"));
  await vi.waitFor(() => expect(received).toContain("realtimeInput"));
  expect(received).not.toContain("toolResponse");
  send({
    serverContent: {
      modelTurn: {
        parts: [
          {
            inlineData: {
              mimeType: "audio/pcm;rate=24000",
              data: Buffer.alloc(960).toString("base64"),
            },
          },
        ],
      },
    },
  });
  await vi.waitFor(() => expect(events.some((e) => e.type === "audio")).toBe(true));
  expect(received).not.toContain("toolResponse");
  send({ serverContent: { turnComplete: true } });
  await vi.waitFor(() => expect(received).toContain("toolResponse"));
  await session.close();
});
it("releases an outcome if the callback voice never acknowledges the waiting request", async () => {
  const { HeldReply, SpokenTurn } = await import("./secondfire-held-reply.js");
  vi.useFakeTimers();
  try {
    const send = vi.fn();
    const queue = HeldReply.forCallbacks({ tools: [{ name: "confirm_time" }] }, send)!;
    const turn = new SpokenTurn();
    turn.start();
    const deliver = vi.fn();
    turn.deliver("confirm_time", deliver);
    queue.request();
    queue.request();
    await vi.advanceTimersByTimeAsync(5001);
    expect(send).toHaveBeenCalledTimes(2);
    expect(deliver).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

import { HeldReply } from "./secondfire-held-reply.js";

it.each(["busy", "unknown", "tagged busy", "started"])(
  "handles a result rejection once: %s",
  (mode) => {
    vi.useFakeTimers();
    try {
      const send = vi.fn();
      const queue = HeldReply.forCallbacks({ tools: [{ name: "confirm_time" }] }, send)!;
      queue.request(true);
      const busy = mode.includes("busy");
      queue.rejected(mode === "tagged busy" ? send.mock.calls[0]![0] : undefined, busy);
      if (busy || mode === "started") queue.started();
      vi.advanceTimersByTime(900);
      expect(send).toHaveBeenCalledTimes(mode === "unknown" ? 2 : 1);
      queue.finished("completed", []);
      expect(send).toHaveBeenCalledTimes(mode === "started" ? 1 : 2);
    } finally {
      vi.useRealTimers();
    }
  },
);

it.each([true, false])(
  "recovers a result when another response starts before the busy error (tagged: %s)",
  (tagged) => {
    const send = vi.fn();
    const queue = HeldReply.forCallbacks({ tools: [{ name: "confirm_time" }] }, send)!;
    queue.request(true);
    queue.started();
    queue.rejected(tagged ? send.mock.calls[0]![0] : undefined, true);
    expect(send).toHaveBeenCalledOnce();
    queue.finished("completed", []);
    expect(send).toHaveBeenCalledTimes(2);
    queue.started();
    queue.finished("completed", []);
    expect(send).toHaveBeenCalledTimes(2);
  },
);
it.each([true, false])(
  "does not repeat a late result when the speculative retry is busy (started: %s)",
  (started) => {
    vi.useFakeTimers();
    try {
      const send = vi.fn();
      const queue = HeldReply.forCallbacks({ tools: [{ name: "confirm_time" }] }, send)!;
      queue.request(true);
      queue.rejected();
      vi.advanceTimersByTime(700);
      expect(send).toHaveBeenCalledTimes(2);
      if (started) queue.started();
      queue.rejected(undefined, true);
      if (!started) queue.started();
      queue.finished("completed", []);
      expect(send).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  },
);
it("keeps a speaking response active after a late unrelated refusal", () => {
  const send = vi.fn();
  const queue = HeldReply.forCallbacks({ tools: [{ name: "confirm_time" }] }, send)!;
  queue.request(true);
  queue.started();
  queue.rejected(send.mock.calls[0]![0]);
  queue.request(true);
  expect(send).toHaveBeenCalledOnce();
  queue.finished("completed", []);
  expect(send).toHaveBeenCalledTimes(2);
  queue.callerSpeaks();
});
