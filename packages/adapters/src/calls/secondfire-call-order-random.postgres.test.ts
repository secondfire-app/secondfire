import type { LiveThreadSnapshot } from "@secondfire/core";
import {
  appendNewerThreadPage,
  leaveThreadWindow,
  openThreadWindow,
  prependThreadHistoryPage,
  reduceThreadSnapshot,
  threadWindowMessages,
} from "@secondfire/core";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { postgresOnly } from "../phone-calls/phone-call.test-support.js";
import type { TestCall, TestRow } from "./secondfire-call-order.test-support.js";
import { liveCallFixture } from "./secondfire-call-order.test-support.js";

/** About a minute for all of them, with both kinds of voice. */
const SEQUENCES = 40;
const STEPS = 30;

const calls = liveCallFixture();
type Shown = LiveThreadSnapshot["messages"][number];

/** The same numbers for the same seed (mulberry32), so a failure can be run again. */
function dice(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  const chance = (share: number) => next() < share;
  const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
  return { chance, pick };
}

/** Words no other line has, so a line is known by its text alone. */
function line(count: number, end = ".") {
  const mark = [...String(count)].map((digit) => "bcdfghlmnp"[Number(digit)]).join("a");
  return `${["libri", "penne", "fogli", "buste"].map((word) => `${word}${mark}o`).join(" ")}${end}`;
}

const sentences = (rows: { text?: string }[]) =>
  rows.flatMap(({ text = "" }) => text.split(/(?<=[.?]) /));

const ids = (rows: readonly { id: string }[]) => rows.map(({ id }) => id);

/** A device with the chat open, that keeps up with it as the web app and the phone do. */
class Device {
  private constructor(
    private readonly call: TestCall,
    private chat: LiveThreadSnapshot,
    private newerCursor: number | null = null,
  ) {}

  static async open(call: TestCall, size: number) {
    const page = await call.page(size);
    const cursor = (await call.eventsAfter(-1)).at(-1)?.seq ?? -1;
    return new Device(call, { ...page, cursor, run: null, activeRuns: [] } as never);
  }

  async keepUp() {
    for (const event of await this.call.eventsAfter(this.chat.cursor ?? -1))
      this.chat = reduceThreadSnapshot<LiveThreadSnapshot>(this.chat, event)!;
  }

  /** Scrolls back by one page; says if there was one. */
  async back(size: number) {
    if (this.chat.olderCursor == null) return false;
    const page = await this.call.page(size, this.chat.olderCursor);
    this.chat = prependThreadHistoryPage<Shown, LiveThreadSnapshot>(this.chat, page)!;
    return true;
  }

  /** Jumps to a message that is not loaded, as a search result does. */
  async jump(size: number, before: number) {
    if (this.newerCursor !== null || before >= (this.chat.olderCursor ?? 0)) return;
    const page = await this.call.page(size, before);
    if (!page.messages.length) return;
    const opened = openThreadWindow<Shown, LiveThreadSnapshot>(this.chat, page);
    this.chat = opened.snapshot;
    this.newerCursor = opened.newerCursor;
  }

  async forward(size: number) {
    if (this.newerCursor === null) return;
    const after = (await this.call.rows({ seq: { gt: this.newerCursor } })).slice(0, size);
    const page = { threadId: this.chat.threadId, messages: after, olderCursor: null };
    const covered = after.at(-1)?.seq;
    const next = appendNewerThreadPage<Shown, LiveThreadSnapshot>(
      this.chat,
      this.newerCursor,
      page,
      covered,
    );
    this.chat = next.snapshot;
    this.newerCursor = next.newerCursor;
  }

  leave() {
    this.chat = leaveThreadWindow<Shown, LiveThreadSnapshot>(this.chat, this.newerCursor);
    this.newerCursor = null;
  }

  /** What it shows, and what it should show of the saved rows. */
  compare(saved: TestRow[]) {
    const { messages, olderCursor } = this.chat;
    const until = this.newerCursor ?? Number.POSITIVE_INFINITY;
    return {
      shown: ids(threadWindowMessages(messages, this.newerCursor)),
      saved: ids(saved.filter(({ seq }) => seq! >= (olderCursor ?? 0) && seq! <= until)),
    };
  }
}

/** One made-up call, and what is true of it whatever the service reports of it. */
class Story {
  readonly log: string[] = [];
  private count = 0;
  /** Everything said or written, in the order it began. `text` is missing while it is unknown. */
  private readonly told: { text?: string }[] = [];
  private talking: { text: string; id?: string; heard: number; line: { text?: string } }[] = [];
  private speaking: { text: string; line: { text?: string } } | undefined;
  private readonly finals: { text: string; id?: string }[] = [];
  private readonly answers: { text: string; known: boolean; over: boolean }[] = [];
  private readonly lost = new Set<string>();
  private readonly asked: string[] = [];
  private spokeSinceAsking = false;
  /** A start without a word yet. Words that come next with no start of their own are taken for it. */
  private silentStart = false;

  constructor(
    private readonly call: TestCall,
    private readonly delegates: boolean,
    private readonly random: ReturnType<typeof dice>,
  ) {}

  get expected() {
    return this.told.flatMap(({ text }) => text ?? []);
  }

  get unread() {
    return this.answers.some(({ known }) => !known);
  }

  private get voice() {
    return this.call.voice;
  }

  /** The bot has not answered these yet. */
  private get waiting() {
    return this.asked.some((id) => !this.voice.toolResults.some(({ callId }) => callId === id));
  }

  /** The answer the voice was given last, if it has not said it. */
  private get given() {
    const { output = "" } = this.voice.toolResults.findLast(({ respond }) => respond) ?? {};
    return this.answers.find(({ text, over }) => !over && output.includes(text));
  }

  private next() {
    this.count += 1;
    return this.count;
  }

  private begins(): { text?: string } {
    const line = {};
    this.told.push(line);
    return line;
  }

  /** The caller begins a sentence. Without its own name for it, only one can be open. */
  begin(started = this.random.chance(0.6)) {
    if (this.talking.length >= (this.delegates ? 1 : 3)) return false;
    // Words lost once and then said again cannot be told from a pause in them.
    const known = this.finals.filter(({ text }) => !this.lost.has(text));
    const again = this.random.chance(0.15) && known.length > 0;
    const text = again ? this.random.pick(known).text : line(this.next());
    const id = this.delegates ? undefined : `item-${this.next()}`;
    const talk = { text, id, heard: 0, line: this.begins() };
    this.talking.push(talk);
    if (started || id || this.silentStart) this.start(id);
    else this.recognize(talk);
    this.spokeSinceAsking = true;
    return true;
  }

  private start(id?: string) {
    this.silentStart = !id;
    this.voice.start(id);
  }

  private recognize(talk: Story["talking"][number]) {
    this.silentStart = false;
    talk.heard = Math.min(4, talk.heard + 1);
    this.voice.words(talk.text.split(" ").slice(0, talk.heard).join(" "));
  }

  /** They go on, maybe after a pause that the service takes for a new start. */
  goOn() {
    const talk = this.talking.at(-1);
    if (!talk || talk.id) return false;
    if (talk.heard && this.random.chance(0.4)) this.start();
    this.recognize(talk);
    return true;
  }

  finish() {
    if (!this.talking.length) return false;
    const talk = this.random.pick(this.talking);
    this.talking = this.talking.filter((other) => other !== talk);
    if (!talk.heard) this.silentStart = false;
    this.voice.hear(talk.text, talk.id);
    talk.line.text = talk.text;
    this.finals.push(talk);
    return true;
  }

  /** The service reports the same final transcript once more. */
  repeat() {
    const named = this.finals.filter(({ id }) => id);
    if (!named.length) return false;
    const { text, id } = this.random.pick(named);
    this.voice.hear(text, id);
    return true;
  }

  /** The final transcript never comes. Speech with no word at all is a noise to anyone. */
  lose() {
    const talk = this.talking.at(-1);
    if (!talk || (!talk.id && !talk.heard)) return false;
    this.talking.pop();
    this.lost.add(talk.text);
    return true;
  }

  /** The voice says something of its own: a line, or while the bot works only a question. */
  speak() {
    if (this.speaking || this.given || this.voiceBusy) return false;
    if (this.waiting) {
      if (!this.spokeSinceAsking) return false;
      const text = line(this.next(), "?");
      this.voice.sound(10);
      // It is heard only once it is known to be a question.
      this.begins().text = text;
      this.voice.say(text);
      return true;
    }
    this.speaking = { text: line(this.next()), line: this.begins() };
    this.voice.sound(10);
    return true;
  }

  private get voiceBusy() {
    // The service stops the voice while the caller talks.
    return this.delegates && this.talking.length > 0;
  }

  /** Its words are transcribed, also if it was interrupted; or they are not. */
  endSpeaking() {
    if (!this.speaking || this.waiting || this.given) return false;
    const { text, line } = this.speaking;
    this.speaking = undefined;
    if (this.random.chance(0.2)) {
      // Nothing tells its next line apart, unless the caller spoke in between.
      this.start(this.delegates ? undefined : `noise-${this.next()}`);
      // Of a caller who is talking it was only a pause, and their words go on.
      const talk = this.delegates ? this.talking[0] : undefined;
      if (talk?.heard) this.recognize(talk);
      return true;
    }
    this.voice.say(text);
    line.text = text;
    return true;
  }

  handOver() {
    if (this.speaking || !this.finals.length) return false;
    const id = `work-${this.next()}`;
    if (this.delegates) this.voice.handOver(id);
    else {
      // These voices send the request in their own words, a line of its own.
      const request = line(this.next());
      this.begins().text = request;
      this.voice.ask(id, request);
    }
    this.asked.push(id);
    this.spokeSinceAsking = false;
    return true;
  }

  async answer() {
    if (!(await this.call.runs()).some(({ status }) => status === "queued")) return false;
    const text = line(this.next());
    this.begins().text = text;
    this.answers.push({ text, known: false, over: false });
    await this.call.answer(text);
    return true;
  }

  /** The voice reads out the answer, to its end or until the caller talks over it. */
  async readOut() {
    const { given } = this;
    if (!given || this.speaking || this.voiceBusy) return false;
    const whole = this.random.chance(0.6);
    const late = !whole && this.random.chance(0.5);
    given.over = true;
    this.voice.sound(whole ? 5 : 60_000);
    if (!late) this.voice.say(given.text, this.delegates);
    if (whole) await new Promise((resolve) => setTimeout(resolve, 10));
    if (!this.begin(true)) this.start(`noise-${this.next()}`);
    if (late) this.voice.say(given.text, this.delegates);
    given.known ||= whole;
    return true;
  }

  /** The same person writes from another device, with the chat in front of them. */
  async type() {
    const text = line(this.next());
    this.begins().text = text;
    await this.call.type(text);
    for (const answer of this.answers) answer.known = true;
    return true;
  }
}

const HAPPENS = [
  ...["begin", "begin", "goOn", "goOn", "finish", "finish", "finish", "repeat", "lose"],
  ...["speak", "endSpeaking", "endSpeaking", "handOver", "answer", "answer", "readOut", "readOut"],
  "type",
] as ("begin" | "goOn" | "finish" | "repeat" | "lose" | "speak" | "endSpeaking")[];

(postgresOnly ? describe : describe.skip)("any order of a live call (PostgreSQL)", () => {
  afterEach(() => calls.endCalls());
  afterAll(() => calls.close());

  const sequences = Array.from({ length: SEQUENCES }, (_, seed) => [seed % 2 === 0, seed] as const);
  it.each(sequences)(
    "keeps the rule (delegates: %s, seed: %s)",
    async (delegates, seed) => {
      const random = dice(seed);
      const call = await calls.connect({ delegates });
      const story = new Story(call, delegates, random);
      const here = await Device.open(call, 100);
      let devices = [here];
      const check = async () => {
        const saved = (await call.rows()) as TestRow[];
        for (const device of devices) {
          await device.keepUp();
          const { shown, saved: due } = device.compare(saved);
          expect(shown, `seed ${seed}: ${story.log.join(" ")}`).toEqual(due);
        }
        return saved;
      };
      for (let step = 0; step < STEPS; ) {
        const happens = random.pick(HAPPENS);
        if (!(await story[happens]())) continue;
        step += 1;
        story.log.push(happens);
        await call.idle();
        const saved = await check();
        expect(await call.unread(), `seed ${seed}: ${story.log.join(" ")}`).toBe(story.unread);
        // Another device opens the chat, scrolls back, or jumps to an old message and returns.
        const other = devices[1];
        if (!other || random.chance(0.1)) devices = [here, await Device.open(call, 2)];
        else if (random.chance(0.2)) await other.back(3);
        else if (random.chance(0.3) && saved.length > 4)
          await other.jump(2, random.pick(saved).seq!);
        else if (random.chance(0.3)) await other.forward(2);
        else if (random.chance(0.4)) other.leave();
      }
      await call.hangUp();
      for (const device of devices) device.leave();
      while (devices[1] && (await devices[1].back(3)));
      devices.push(await Device.open(call, 1_000));
      const saved = await check();
      const what = `seed ${seed}: ${story.log.join(" ")}`;
      expect(sentences(saved), what).toEqual(story.expected);
      expect(await call.unread(), what).toBe(story.unread);
    },
    30_000,
  );
});
