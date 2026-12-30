import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { AdapterContext } from "@secondfire/adapter-kit";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { WebSocketServer } from "ws";
import { postgresOnly } from "../phone-calls/phone-call.test-support.js";
import { openOpenAIRealtimeSession } from "../providers/voice/openai/openai-realtime.js";
import { liveCallFixture } from "./secondfire-call-order.test-support.js";

const calls = liveCallFixture();
const CHUNK = Buffer.alloc(50 * 48).toString("base64");

(postgresOnly ? describe : describe.skip)("an answer read by OpenAI Realtime (PostgreSQL)", () => {
  let server: WebSocketServer;
  let openai: WebSocket;
  let asked: string[];

  beforeEach(async () => {
    asked = [];
    server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    server.on("connection", (ws) => {
      openai = ws;
      ws.on("message", (raw) => {
        const event = JSON.parse(raw.toString());
        asked.push(event.type);
        if (event.type === "session.update")
          ws.send(JSON.stringify({ type: "session.updated", session: event.session }));
      });
    });
    await once(server, "listening");
  });
  afterEach(async () => {
    await calls.endCalls();
    for (const ws of server.clients) ws.terminate();
    await new Promise((resolve) => server.close(resolve));
  });
  afterAll(() => calls.close());

  it.each([
    ["read when they hang up right after its end", 0, 410, false],
    ["unread when its first sound was still on the way", 800, 600, true],
  ])("is %s", async (_, delayMs, hangsUpAfter, unread) => {
    const { port } = server.address() as AddressInfo;
    const call = await calls.connect({
      openVoice: (request) =>
        openOpenAIRealtimeSession(
          { ...request, apiKey: "sk-test" },
          { signal: new AbortController().signal } as AdapterContext,
          { url: `ws://127.0.0.1:${port}/v1/realtime` },
        ),
    });
    const says = (...events: object[]) => {
      for (const event of events) openai.send(JSON.stringify(event));
    };
    const args = JSON.stringify({ request: "Quanti sono?" });
    const ask = { type: "function_call", call_id: "count", name: "ask_bot", arguments: args };
    says(
      { type: "input_audio_buffer.speech_started", item_id: "q" },
      {
        type: "conversation.item.input_audio_transcription.completed",
        item_id: "q",
        transcript: "Quanti sono?",
      },
      { type: "response.created", response: { id: "r1" } },
      { type: "response.done", response: { id: "r1", status: "completed", output: [ask] } },
    );
    await call.answer("Due.");
    expect(await call.unread()).toBe(true);
    await vi.waitFor(() => expect(asked).toContain("response.create"), { timeout: 5_000 });
    call.device.delayMs = delayMs;
    const item = { item_id: "a", response_id: "r2" };
    says(
      { type: "response.created", response: { id: "r2" } },
      ...Array.from({ length: 7 }, () => ({
        ...{ type: "response.output_audio.delta", delta: CHUNK },
        ...item,
      })),
      { type: "response.output_audio.done", ...item },
      { type: "response.output_audio_transcript.done", transcript: "Due.", ...item },
      { type: "response.done", response: { id: "r2", status: "completed", output: [] } },
    );
    if (!delayMs)
      await vi.waitFor(() => expect(call.device.chunks).toBe(7), { timeout: 5_000, interval: 5 });
    await new Promise((resolve) => setTimeout(resolve, hangsUpAfter));
    expect(call.device.chunks).toBe(delayMs ? 0 : 7);
    await call.hangUp();
    expect(await call.unread()).toBe(unread);
  });
});
