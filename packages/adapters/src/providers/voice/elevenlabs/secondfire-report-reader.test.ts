import type { RealtimeVoiceEvent } from "@rakazo/adapter-kit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LIVE_VOICE_TOOLS } from "../../../calls/live-voice.tool-definition.js";
import { callLines } from "../../../calls/secondfire-call-lines.js";
import { openElevenLive } from "./secondfire-live.js";
import { context, elevenFixture } from "./secondfire-live.test-support.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function call(language?: string) {
  const eleven = elevenFixture();
  const heard: string[] = [];
  const session = await openElevenLive(
    {
      apiKey: eleven.apiKey,
      language,
      instructions: "",
      voiceId: "voice-test",
      tools: LIVE_VOICE_TOOLS,
      audioFormat: "pcm16_24k",
      delegation: { instructions: "", context: "" },
      onEvent: (event: RealtimeVoiceEvent) => {
        if (event.type === "audio") heard.push(`(${event.payload})`);
        if (event.type === "transcript" && event.speaker === "agent") heard.push(event.text);
      },
    },
    context,
    eleven.connect,
  );
  return {
    ...eleven,
    heard,
    session,
    report: (text: string) => session.toolResult("1", text, true),
    line: (text: string) => session.instruct(text),
    mic: (pcm: Buffer) => session.appendAudio(pcm.toString("base64")),
    sent: () => eleven.frames.filter(({ type }) => type === "user_message").map(({ text }) => text),
    sound: (payload: string, id: number) =>
      eleven.emit({ type: "audio", audio_event: { event_id: id, audio_base_64: payload } }),
    words: (text: string) =>
      eleven.emit({ type: "agent_response", agent_response_event: { agent_response: text } }),
    complete: (id: number) =>
      eleven.emit({
        type: "agent_response_complete",
        agent_response_complete_event: { event_id: id },
      }),
    interruption: (id: number) =>
      eleven.emit({ type: "interruption", interruption_event: { event_id: id } }),
  };
}

it.each([
  [undefined, "it"],
  ["pl-PL", "pl"],
])("says which language its voice was set to (%s)", async (chosen, language) => {
  const { rest, session } = await call(chosen);
  const created = JSON.parse(String(rest.mock.calls[0]![1].body));
  expect(created.conversation_config.agent.language).toBe(language);
  expect(callLines(session.language)).toBe(callLines(language));
});

it("asks the service for the event that ends a reply", async () => {
  const { rest } = await call();
  const created = JSON.parse(String(rest.mock.calls[0]![1].body));
  expect(created.conversation_config.conversation.client_events).toContain(
    "agent_response_complete",
  );
});

it("reads a report whole past its transcript, then shuts before the voice answers by itself", async () => {
  const c = await call();
  c.hear("Nuovi lead?", 1);
  c.sound("cenno", 2);
  c.report("Due lead oggi, dal sito.");
  c.sound("resto del cenno", 2);
  c.sound("uno", 3);
  c.words("Due lead oggi, dal sito.");
  c.sound("due", 4);
  c.complete(4);
  c.sound("non ho accesso", 5);
  c.words("Non ho accesso.");
  expect(c.heard).toEqual(["(uno)", "(due)", "Due lead oggi, dal sito."]);
});

it("shuts after a quiet moment when the end event never comes", async () => {
  const c = await call();
  c.report("Due lead.");
  c.sound("due", 3);
  c.words("Due lead.");
  vi.advanceTimersByTime(1_500);
  c.sound("non ho accesso", 4);
  expect(c.heard).toEqual(["(due)", "Due lead."]);
});

it.each([true, false])(
  "plays a report whose words come before its sound (end event: %s)",
  async (ends) => {
    const c = await call();
    c.sound("cenno", 2);
    c.report("Due lead.");
    c.words("Non ho accesso.");
    c.words("Due lead.");
    c.sound("due", 3);
    if (ends) c.complete(3);
    else vi.advanceTimersByTime(1_500);
    c.sound("non ho accesso", 4);
    expect(c.heard).toEqual(["(due)", "Due lead."]);
  },
);

it("shuts by itself when a report has no words, or was never spoken", async () => {
  const c = await call();
  c.sound("cenno", 2);
  c.report("Due lead.");
  c.sound("due", 3);
  vi.advanceTimersByTime(10_000);
  c.sound("non ho accesso", 4);
  c.line("Un attimo, guardo.");
  vi.advanceTimersByTime(10_000);
  c.sound("non trovo niente", 5);
  expect(c.heard).toEqual(["(due)"]);
  expect(c.sent()).toHaveLength(2);
});

it("does not lose or repeat a report that cut the voice's own muted reply off", async () => {
  const c = await call();
  c.hear("Nuovi lead?", 1);
  c.sound("cenno", 2);
  c.report("Due lead.");
  c.interruption(2);
  vi.advanceTimersByTime(3_000);
  c.sound("due", 3);
  c.words("Due lead.");
  c.complete(3);
  vi.advanceTimersByTime(30_000);
  expect(c.heard).toEqual(["(due)", "Due lead."]);
  expect(c.sent()).toHaveLength(1);
});

it("reads a report again after a cough, once the caller is quiet, and only once", async () => {
  const c = await call();
  const loud = Buffer.from(Int16Array.from({ length: 480 }, () => 5_000).buffer);
  c.report("Due lead.");
  c.sound("d", 3);
  c.interruption(3);
  vi.advanceTimersByTime(1_000);
  c.mic(loud);
  vi.advanceTimersByTime(1_200);
  expect(c.sent()).toHaveLength(1);
  vi.advanceTimersByTime(2_000);
  expect(c.sent()).toHaveLength(2);
  c.sound("due", 5);
  c.interruption(5);
  vi.advanceTimersByTime(30_000);
  expect(c.sent()).toHaveLength(2);
});

it("keeps an unheard report through the caller's next question, and drops one they cut off", async () => {
  const c = await call();
  c.report("Due lead.");
  c.hear("E gli ordini?", 4);
  expect(c.sent().at(-1)).toContain("Due lead.");
  expect(c.sent()).toHaveLength(2);
  c.line("Ci sono, sto guardando.");
  c.report("Tre ordini.");
  expect(c.sent().at(-1)).toMatch(/Due lead\.\nTre ordini\./);
  c.sound("due", 5);
  c.interruption(5);
  c.hear("Ho capito, grazie.", 6);
  vi.advanceTimersByTime(30_000);
  c.sound("ancora", 7);
  expect(c.sent()).toHaveLength(3);
  expect(c.heard).toEqual(["(due)"]);
});
