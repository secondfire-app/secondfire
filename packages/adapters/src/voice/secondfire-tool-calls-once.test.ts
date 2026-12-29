import type { RealtimeVoiceEvent, RealtimeVoiceSession } from "@secondfire/adapter-kit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LiveVoiceModel } from "../calls/live-voice-model.js";

const ask = (callId: string) =>
  ({ type: "tool_call", callId, name: "ask_bot", arguments: '{"request":"Count"}' }) as const;

/** A live call whose voice calls tools. `sessions` are the ways its services report events. */
async function call() {
  const sessions: ((event: RealtimeVoiceEvent) => void)[] = [];
  const works: string[] = [];
  const answers: string[] = [];
  const model = new LiveVoiceModel({
    request: { instructions: "", tools: [] },
    open: async (request) => {
      sessions.push(request.onEvent);
      const session: RealtimeVoiceSession = {
        appendAudio: () => true,
        instruct: () => undefined,
        toolResult: (callId) => void answers.push(callId),
        close: async () => undefined,
      };
      return { provider: "fake", session };
    },
    renewedContext: (said) => said,
    onEvent: (event) => {
      if (event.type === "tool_call") works.push(event.callId);
    },
  });
  await model.open();
  return { sessions, works, answers, model };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("does the work of a repeated tool call once, before and after its answer", async () => {
  const { sessions, works, answers, model } = await call();
  sessions[0]!(ask("a"));
  sessions[0]!(ask("a"));
  model.answer("a", "Two.", true);
  sessions[0]!(ask("a"));
  model.answer("a", "Two.", true);
  expect(works).toEqual(["a"]);
  expect(answers).toEqual(["a"]);
});

it("does the same work again for another tool call, and in a session that took over", async () => {
  const { sessions, works } = await call();
  sessions[0]!(ask("a"));
  sessions[0]!(ask("b"));
  vi.advanceTimersByTime(60_000);
  sessions[0]!({ type: "closed", error: "lost", renewable: true });
  await vi.advanceTimersByTimeAsync(0);
  sessions[1]!(ask("a"));
  expect(works).toEqual(["a", "b", "a"]);
});
