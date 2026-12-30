import type { RealtimeFanout, RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import type { LiveVoiceServerMessage } from "@secondfire/contracts/voice-live";
import { callLines } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { expect, vi } from "vitest";
import { InMemoryJobQueue } from "../runs/wakeups/in-memory-job-queue.js";
import { RunJobPublisher, RunStarter } from "../runs/wakeups/run-wakeup.js";
import { LIVE_VOICE_DELEGATION_REPLIES, LIVE_VOICE_TOOL_REPLIES } from "./live-voice.prompt.js";
import { sayExactly } from "./secondfire-call-answer.prompt.js";
import { placed } from "./secondfire-call-order.test-support.js";

/** The parts of the live voice bridge's test call that these use. */
interface TestCall {
  session: {
    hear(text: string): void;
    say(text: string, relayed?: boolean): void;
    emit(event: RealtimeVoiceEvent): void;
    instructions: string[];
    toolResults: { callId: string; output: string; respond: boolean }[];
    unfinished: RealtimeVoiceEvent[];
    request: { onCaption?: (speaker: "party" | "agent", text: string) => void };
  };
  client: { terminate(): void; send(data: string): void; readyState: number; CLOSED: number };
  toClient: LiveVoiceServerMessage[];
  newestRun(count: number): Promise<{ id: string }>;
  steered(): Promise<{ messageId: string } | null>;
  chat(): Promise<string[]>;
  finish(id: string, text: string, unread?: { messageId: string }): Promise<void>;
  runs(): Promise<unknown[]>;
  nextPlace(): Promise<number>;
  startTeaching(): void;
}

const SLOW = { timeout: 10_000 };
/** The test caller's app is in Polish. */
const lines = callLines("pl-PL");

/** What reached the device, sound and words. */
const heard = (call: TestCall) =>
  call.toClient.flatMap((message) =>
    message.type === "audio"
      ? [`(${message.payload})`]
      : message.type === "transcript" && message.speaker === "bot"
        ? [message.text]
        : [],
  );

const utter = (call: TestCall, text: string, sound: string, relayed?: boolean) => {
  call.session.emit({ type: "audio", payload: sound });
  call.session.emit({ type: "transcript", speaker: "agent", text, relayed });
};

const handOver = (call: TestCall, callId: string, text: string, tool = false) => {
  call.session.hear(text);
  call.session.emit(
    tool
      ? { type: "tool_call", callId, name: "ask_bot", arguments: JSON.stringify({ request: text }) }
      : { type: "delegation", callId },
  );
};

const hangUp = async (call: TestCall, stop?: boolean) => {
  call.client.send(JSON.stringify({ type: "end", stop }));
  await vi.waitFor(() => expect(call.client.readyState).toBe(call.client.CLOSED), SLOW);
};

export async function dropCallDuringLookup(call: TestCall) {
  handOver(call, "check", "Nuovi lead?");
  call.client.terminate();
  const run = await call.newestRun(1);
  await vi.waitFor(async () =>
    expect(await call.chat()).toEqual(["user: Nuovi lead?", "bot: voice_call"]),
  );
  await call.finish(run.id, "Due.");
  expect(await call.runs()).toHaveLength(1);
  expect(await call.chat()).toEqual(["user: Nuovi lead?", "bot: voice_call", "bot: Due."]);
}

/** A slow lookup: one neutral line, a reply to "are you there?", a question, then the answer. */
export async function talkDuringLookup(call: TestCall) {
  const { session } = call;
  handOver(call, "check", "Nuovi lead?");
  const run = await call.newestRun(1);
  session.request.onCaption?.("agent", "No access.");
  utter(call, "No access.", "denial");
  await vi.waitFor(() => expect(session.instructions).toEqual([sayExactly(lines.wait)]), SLOW);
  utter(call, lines.wait, "wait");
  session.hear("Ci sei?");
  utter(call, "I found nothing.", "guess");
  await vi.waitFor(() => expect(session.instructions).toHaveLength(2), SLOW);
  expect(session.instructions[1]).toBe(sayExactly(lines.still));
  utter(call, lines.still, "still");
  session.hear("E quello?");
  // The answer comes after the question was said.
  await placed(call, () => utter(call, "What do you mean?", "question"));
  await call.finish(run.id, "Due.");
  const result = LIVE_VOICE_DELEGATION_REPLIES.resultFor("Nuovi lead?", "Due.");
  await vi.waitFor(
    () => expect(session.toolResults).toEqual([{ callId: "check", output: result, respond: true }]),
    SLOW,
  );
  utter(call, "Due.", "answer", true);
  await vi.waitFor(() =>
    expect(heard(call)).toEqual([
      "(wait)",
      lines.wait,
      "(still)",
      lines.still,
      "(question)",
      "What do you mean?",
      "(answer)",
      "Due.",
    ]),
  );
  expect(call.toClient).not.toContainEqual(expect.objectContaining({ type: "caption" }));
  session.hear("Grazie.");
  session.hear("Ciao.");
  await vi.waitFor(
    async () =>
      expect(await call.chat()).toEqual([
        "user: Nuovi lead?",
        "user: Ci sei?",
        `bot: ${lines.still}`,
        "user: E quello?",
        "bot: What do you mean?",
        "bot: Due.",
      ]),
    SLOW,
  );
}

/** The line answers the tool call, so the bot's answer comes as news and still opens the voice. */
export async function answerToolCallTwice(call: TestCall) {
  const { session } = call;
  handOver(call, "check", "Nuovi lead?", true);
  const run = await call.newestRun(1);
  await vi.waitFor(() => expect(session.toolResults).toHaveLength(1), SLOW);
  expect(session.toolResults[0]).toMatchObject({ output: sayExactly(lines.wait), respond: true });
  utter(call, lines.wait, "wait");
  utter(call, "No access.", "denial");
  await call.finish(run.id, "Due.");
  const news = LIVE_VOICE_TOOL_REPLIES.laterNews("Due.");
  await vi.waitFor(() => expect(session.instructions).toEqual([news]), SLOW);
  utter(call, "Due.", "answer");
  await vi.waitFor(() => expect(heard(call)).toEqual(["(wait)", lines.wait, "(answer)", "Due."]));
}

/** The first answer does not let a guess about the second question out. */
export async function keepSecondQuestionShut(call: TestCall) {
  const { session } = call;
  handOver(call, "leads", "Nuovi lead?");
  const run = await call.newestRun(1);
  handOver(call, "orders", "E gli ordini?");
  await vi.waitFor(async () => expect(await call.steered()).not.toBeNull(), SLOW);
  const joined = await call.steered();
  await call.finish(run.id, "Due lead.", { messageId: joined!.messageId });
  await vi.waitFor(
    () => expect(call.session.toolResults.some(({ respond }) => respond)).toBe(true),
    SLOW,
  );
  // The words of the request are in what the model was given, not in what the bot wrote.
  session.emit({ type: "party_speaking" });
  utter(call, "Nuovi lead.", "echo");
  utter(call, "Due lead.", "leads", true);
  utter(call, "No access to orders.", "denial", true);
  const next = await call.newestRun(2);
  await call.finish(next.id, "Tre ordini.");
  await vi.waitFor(
    () => expect(call.session.toolResults.filter(({ respond }) => respond)).toHaveLength(2),
    SLOW,
  );
  utter(call, "Tre ordini.", "orders", true);
  await vi.waitFor(() =>
    expect(heard(call)).toEqual(["(leads)", "Due lead.", "(orders)", "Tre ordini."]),
  );
}

/** A goodbye during a lookup is answered before the call ends. */
export async function sayGoodbyeDuringLookup(call: TestCall, tool: boolean) {
  const { session } = call;
  handOver(call, "check", "Nuovi lead?", tool);
  await call.newestRun(1);
  session.hear("Do widzenia!");
  session.emit(
    tool
      ? { type: "tool_call", callId: "end", name: "end_call", arguments: "{}" }
      : { type: "delegation", callId: "end" },
  );
  const line = sayExactly(lines.goodbye);
  await vi.waitFor(
    () =>
      expect([...session.instructions, ...session.toolResults.map((r) => r.output)]).toContain(
        line,
      ),
    SLOW,
  );
  utter(call, lines.goodbye, "goodbye");
  await vi.waitFor(() => expect(call.client.readyState).toBe(call.client.CLOSED), SLOW);
  expect(heard(call)).toEqual(["(goodbye)", lines.goodbye]);
}

/** The caller hangs up before the model hands their last words over. */
export async function hangUpAfterRequest(call: TestCall, stop = false) {
  call.session.emit({ type: "speech_started" });
  call.session.hear("Ah, e mandami il riepilogo.");
  await hangUp(call, stop);
  await vi.waitFor(async () =>
    expect(await call.chat()).toEqual(["user: Ah, e mandami il riepilogo."]),
  );
  expect(await call.runs()).toHaveLength(stop ? 0 : 1);
}

/** Words the model answered, or handed over before their transcript came, are not sent again. */
export async function hangUpAfterAnswer(call: TestCall) {
  const { session } = call;
  session.emit({ type: "speech_started" });
  session.hear("Ciao!");
  utter(call, "Ciao, dimmi.", "hello");
  session.emit({ type: "speech_started" });
  session.emit({
    type: "tool_call",
    callId: "check",
    name: "ask_bot",
    arguments: JSON.stringify({ request: "Nuovi lead?" }),
  });
  session.hear("Nuovi lead?");
  await call.newestRun(1);
  await hangUp(call);
  expect(await call.runs()).toHaveLength(1);
  expect(await call.steered()).toBeNull();
}

/** While the bot checks, the voice let these words go: it was muted, or never speaks then. */
export async function hangUpAfterSmallTalk(call: TestCall, silent: boolean) {
  const { session } = call;
  handOver(call, "check", "Nuovi lead?", true);
  await call.newestRun(1);
  for (const words of ["Ci sei?", "Va bene."]) {
    session.emit({ type: "speech_started" });
    session.hear(words);
    if (!silent) utter(call, "I found nothing.", "guess");
  }
  await hangUp(call);
  expect(await call.runs()).toHaveLength(1);
  expect(await call.steered()).toBeNull();
  expect(await call.chat()).toEqual(expect.arrayContaining(["user: Ci sei?", "user: Va bene."]));
}

export async function hangUpWhileTeaching(call: TestCall) {
  call.session.emit({ type: "speech_started" });
  call.session.hear("Ah, e mandami il riepilogo.");
  call.startTeaching();
  await hangUp(call);
  expect(await call.chat()).toEqual([]);
  expect(await call.runs()).toEqual([]);
}

// Exercise the database wake under the caller’s context. The fixture completes runs itself.
export function voiceJobs(prisma: PrismaClient, realtime: RealtimeFanout) {
  return new RunJobPublisher(prisma, new InMemoryJobQueue(), new RunStarter(realtime));
}
