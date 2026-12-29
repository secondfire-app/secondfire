import type { RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import { expect, vi } from "vitest";
import type { WebSocket } from "ws";

/** The parts of the live voice bridge's test call that these use. */
interface TestCall {
  session: {
    hear(text: string): void;
    say(text: string): void;
    toolResults: { output: string; respond: boolean }[];
    emit(event: RealtimeVoiceEvent): void;
  };
  client: WebSocket;
  comeBack(): Promise<{ client: WebSocket }>;
  newestRun(count: number): Promise<{ id: string }>;
  chat(): Promise<string[]>;
  finish(id: string, text: string): Promise<void>;
  runs(): Promise<unknown[]>;
  nextPlace(): Promise<number>;
  /** The same person writes in the chat from another device. */
  type(text: string): Promise<unknown>;
  unread(): Promise<boolean | undefined>;
  /** What the event of a user's message told the clients, and the position it was written at. */
  told(text: string): Promise<{ seq?: number; placeBefore?: string[]; at: number }>;
}

const SLOW = { timeout: 10_000 };

/**
 * Makes a sound and waits until its place in the chat is taken, as the answer comes well after it.
 * Places are taken behind lines still being written, so wait until the chat stops moving.
 */
export async function placed(call: Pick<TestCall, "nextPlace">, sound: () => void): Promise<void> {
  let last = await call.nextPlace();
  sound();
  let moved = false;
  await vi.waitFor(
    async () => {
      const next = await call.nextPlace();
      const still = next === last;
      moved ||= !still;
      last = next;
      expect(moved && still).toBe(true);
    },
    { ...SLOW, interval: 300 },
  );
}

const startTalking = (call: TestCall) =>
  placed(call, () => call.session.emit({ type: "speech_started" }));

const lookUp = async (call: TestCall) => {
  call.session.hear("Nuovi lead?");
  call.session.emit({ type: "delegation", callId: "check" });
  return call.newestRun(1);
};

const hangUp = async (client: WebSocket) => {
  client.send(JSON.stringify({ type: "end" }));
  await vi.waitFor(() => expect(client.readyState).toBe(client.CLOSED), SLOW);
};

const chatIs = (call: TestCall, lines: string[]) =>
  vi.waitFor(async () => expect(await call.chat()).toEqual(lines), SLOW);

/** The bot answers while the caller is still talking. */
export async function answerWhileTalking(call: TestCall) {
  const run = await lookUp(call);
  await startTalking(call);
  await call.finish(run.id, "Due.");
  call.session.hear("Ci sei?");
  await hangUp(call.client);
  await chatIs(call, ["user: Nuovi lead?", "user: Ci sei?", "bot: Due."]);
}

/** The caller cuts the voice off, and both are older than the answer. */
export async function answerAfterInterruption(call: TestCall) {
  const run = await lookUp(call);
  await startTalking(call);
  call.session.hear("E quello?");
  call.session.say("Quale intendi?");
  await startTalking(call);
  call.session.hear("Lascia stare.");
  await call.finish(run.id, "Due.");
  await hangUp(call.client);
  await chatIs(call, [
    "user: Nuovi lead?",
    "user: E quello?",
    "bot: Quale intendi?",
    "user: Lascia stare.",
    "bot: Due.",
  ]);
}

/** Sound held back and thrown away keeps no place for what the voice says later. */
export async function interruptionOfHeldSound(call: TestCall) {
  const run = await lookUp(call);
  call.session.emit({ type: "audio", payload: "guess" });
  await startTalking(call);
  call.session.hear("Prima?");
  await placed(call, () => call.session.say("Quale intendi?"));
  await call.finish(run.id, "Due.");
  await hangUp(call.client);
  await chatIs(call, ["user: Nuovi lead?", "user: Prima?", "bot: Quale intendi?", "bot: Due."]);
}

/** The provider takes seconds to close a sentence, and the answer goes to the voice meanwhile. */
export async function pauseBeforeTheTranscript(call: TestCall) {
  const run = await lookUp(call);
  await placed(call, () => call.session.emit({ type: "party_speaking" }));
  await call.finish(run.id, "Due.");
  await vi.waitFor(
    () => expect(call.session.toolResults.some(({ respond }) => respond)).toBe(true),
    SLOW,
  );
  call.session.hear("Prima?");
  await hangUp(call.client);
  await chatIs(call, ["user: Nuovi lead?", "user: Prima?", "bot: Due."]);
}

/** An answer written while the caller was talking was not seen by writing their words. */
export async function unseenAnswer(call: TestCall) {
  await answerWhileTalking(call);
  expect(await call.unread()).toBe(true);
}

/** Words said before anything was handed over are not overtaken by written ones. */
export async function writtenAfterSpoken(call: TestCall) {
  await startTalking(call);
  call.session.hear("Prima?");
  await call.type("Scritto");
  call.session.emit({ type: "delegation", callId: "check" });
  await call.newestRun(1);
  await chatIs(call, ["user: Prima?", "user: Scritto"]);
}

/** More is written during the words than an app loads at once. */
export async function manyLinesMeanwhile(call: TestCall) {
  const run = await lookUp(call);
  await startTalking(call);
  await call.finish(run.id, "Due.");
  for (let line = 0; line < 45; line += 1) await call.type(`Riga ${line}`);
  call.session.hear("Ci sei?");
  await hangUp(call.client);
  await vi.waitFor(async () => expect((await call.chat()).at(-1)).toBe("user: Riga 44"), SLOW);
  await vi.waitFor(async () => expect(await call.chat()).toContain("user: Ci sei?"), SLOW);
  const { seq, placeBefore, at } = await call.told("Ci sei?");
  expect(seq).toBe(at);
  expect(placeBefore).toHaveLength(46);
}

/** A second request is handed over after the answer to the first one was written. */
export async function handOverAfterAnswer(call: TestCall) {
  const run = await lookUp(call);
  await startTalking(call);
  await call.finish(run.id, "Due lead.");
  call.session.hear("E gli ordini?");
  call.session.emit({ type: "delegation", callId: "orders" });
  await call.newestRun(2);
  // Already in place as the run appears: the question, its run and its place are one write.
  const chat = ["user: Nuovi lead?", "user: E gli ordini?", "bot: Due lead."];
  expect(await call.chat()).toEqual(chat);
  const { seq, at } = await call.told("E gli ordini?");
  expect(seq).toBe(at);
}

/** The device drops after the caller spoke, and the answer arrives before it is back. */
export async function answerWhileAway(call: TestCall) {
  const run = await lookUp(call);
  await startTalking(call);
  call.session.hear("Ci sei?");
  call.client.terminate();
  await vi.waitFor(() => expect(call.client.readyState).toBe(call.client.CLOSED), SLOW);
  await call.finish(run.id, "Due.");
  const back = await call.comeBack();
  await hangUp(back.client);
  await chatIs(call, ["user: Nuovi lead?", "user: Ci sei?", "bot: Due."]);
}

/** The call is lost for good halfway through. */
export async function loseCallAfterAnswer(call: TestCall) {
  const run = await lookUp(call);
  await startTalking(call);
  call.session.hear("Ci sei?");
  await call.finish(run.id, "Due.");
  call.client.terminate();
  await chatIs(call, ["user: Nuovi lead?", "user: Ci sei?", "bot: Due.", "bot: voice_call"]);
}

/** A voice that calls tools holds the caller's words itself until it answers them. */
export async function answerToToolVoiceWhileTalking(call: TestCall) {
  call.session.emit({ type: "speech_started" });
  call.session.hear("Nuovi lead?");
  call.session.emit({
    type: "tool_call",
    callId: "check",
    name: "ask_bot",
    arguments: JSON.stringify({ request: "Nuovi lead?" }),
  });
  const run = await call.newestRun(1);
  await startTalking(call);
  await call.finish(run.id, "Due.");
  call.session.hear("Ci sei?");
  await hangUp(call.client);
  // The request can show twice with these voices, with or without places; only order counts here.
  await vi.waitFor(
    async () =>
      expect([...new Set(await call.chat())]).toEqual([
        "user: Nuovi lead?",
        "user: Ci sei?",
        "bot: Due.",
      ]),
    SLOW,
  );
}
