import type { RealtimeVoiceEvent, RealtimeVoiceSession } from "@secondfire/adapter-kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveVoiceModel } from "../calls/live-voice-model.js";
import { ToolCallLog } from "./secondfire-tool-calls-once.js";
import { TOOL_CALL_REPLIES } from "./secondfire-tool-calls-once.prompt.js";

const ask = (callId: string, args = '{"request":"Count"}', name = "ask_bot") =>
  ({ type: "tool_call", callId, name, arguments: args }) as const;

/** A live call whose voice calls tools. `sessions` are the ways its services report events. */
async function call({ awaitsRepeatedCalls = false } = {}) {
  const sessions: ((event: RealtimeVoiceEvent) => void)[] = [];
  const works: string[] = [];
  const answers: string[] = [];
  const spoken: string[] = [];
  const model = new LiveVoiceModel({
    request: { instructions: "", tools: [] },
    open: async (request) => {
      sessions.push(request.onEvent);
      const session: RealtimeVoiceSession = {
        awaitsRepeatedCalls,
        appendAudio: () => true,
        instruct: (text) => void spoken.push(text),
        toolResult: (callId, output) => void answers.push(`${callId}: ${output}`),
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
  /** Another session goes on with the call. */
  const takeOver = async () => {
    vi.advanceTimersByTime(60_000);
    sessions.at(-1)!({ type: "closed", error: "lost", renewable: true });
    await vi.advanceTimersByTimeAsync(0);
    return sessions.at(-1)!;
  };
  return { sessions, works, answers, spoken, model, report: sessions[0]!, takeOver };
}

const breaksOff = (model: LiveVoiceModel, callId: string) =>
  expect(model.works({ callId }, () => Promise.reject(new Error("lost")))).rejects.toThrow("lost");

describe("a tool call of a voice service", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("is done once however often it is reported, before and after its answer", async () => {
    const { report, works, answers, model } = await call();
    report(ask("a"));
    report(ask("a"));
    model.answer("a", "Two.", true);
    report(ask("a"));
    model.answer("a", "Two.", true);
    expect(works).toEqual(["a"]);
    expect(answers).toEqual(["a: Two."]);
  });

  it("gets its outcome again after it ended, where the session waits for it again", async () => {
    const { report, works, answers, model } = await call({ awaitsRepeatedCalls: true });
    report(ask("a"));
    report(ask("a"));
    expect(answers).toEqual([]);
    model.answer("a", "Two.", true);
    report(ask("a"));
    expect(works).toEqual(["a"]);
    expect(answers).toEqual(["a: Two.", "a: Two."]);
  });

  it("is not tried again after it failed, since it may have been done", async () => {
    const { report, works, answers, model } = await call({ awaitsRepeatedCalls: true });
    report(ask("a"));
    await breaksOff(model, "a");
    report(ask("a"));
    expect(works).toEqual(["a"]);
    expect(answers).toEqual(Array(2).fill(`a: ${TOOL_CALL_REPLIES.failed}`));
    // One that was answered did not fail for the model.
    report(ask("b"));
    model.answer("b", "Two.", true);
    await breaksOff(model, "b");
    expect(answers.slice(2)).toEqual(["b: Two."]);
  });

  it("is not done when its id is that of another request, and says so", async () => {
    const { report, works, answers, model } = await call({ awaitsRepeatedCalls: true });
    report(ask("a"));
    report(ask("a", '{"request":"Erase"}'));
    report(ask("a", '{"request":"Count"}', "end_call"));
    // An answer now would be taken for that of the first, which is still at work.
    expect(answers).toEqual([]);
    model.answer("a", "Two.", true);
    report(ask("a", '{"request":"Erase"}'));
    expect(works).toEqual(["a"]);
    expect(answers).toEqual(["a: Two.", `a: ${TOOL_CALL_REPLIES.conflict}`]);
  });

  it("is done each time when it has no id, and its failure is told", async () => {
    const { report, works, answers, model } = await call();
    report(ask(""));
    await breaksOff(model, "");
    expect(answers).toEqual([`: ${TOOL_CALL_REPLIES.failed}`]);
    report(ask("", '{"request":"Erase"}'));
    report(ask(undefined as never));
    expect(works).toEqual(["", "", undefined]);
  });

  it("is done again under another id, and in a session that took over", async () => {
    const { report, works, takeOver } = await call();
    report(ask("a"));
    report(ask("b"));
    const next = await takeOver();
    next(ask("a"));
    next(ask("a"));
    expect(works).toHaveLength(3);
  });

  it.each(["fails", "ends"])(
    "keeps its outcome when one of an earlier session with its id %s later",
    async (old) => {
      const c = await call({ awaitsRepeatedCalls: true });
      c.report(ask("a"));
      const next = await c.takeOver();
      next(ask("a"));
      const [first, second] = c.works as [string, string];
      if (old === "fails") await breaksOff(c.model, first);
      else c.model.answer(first, "Old.", true);
      expect(c.answers).toEqual([]);
      // What the earlier one found out is still told, as news.
      expect(c.spoken).toEqual(old === "fails" ? [] : [expect.stringContaining("Old.")]);
      c.model.answer(second, "New.", true);
      next(ask("a"));
      expect(c.answers).toEqual(["a: New.", "a: New."]);
    },
  );

  it("can be asked about before anything waits for it", () => {
    const calls = new ToolCallLog();
    expect(calls.take(ask("a", '{"one":1,"two":[2]}'))).toEqual({ is: "new" });
    expect(calls.take(ask("a", '{ "two": [2], "one": 1 }'))).toEqual({ is: "working" });
    calls.answered("a", "Two.", true);
    calls.answered("a", "Later news.", false);
    const outcome = { output: "Two.", respond: true };
    expect(calls.take(ask("a", '{"one":1,"two":[2]}'))).toEqual({ is: "done", outcome });
    expect(calls.take(ask("a", "not JSON"))).toEqual({ is: "conflict", outcome });
  });
});
