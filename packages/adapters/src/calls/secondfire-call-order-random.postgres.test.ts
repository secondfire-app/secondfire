import type { LiveThreadSnapshot } from "@secondfire/core";
import {
  appendNewerThreadPage,
  leaveThreadWindow,
  mergeThreadHistory,
  openThreadWindow,
  prependThreadHistoryPage,
  readTooEarly,
  reduceThreadSnapshot,
  threadBesidePage,
  threadWindowMessages,
} from "@secondfire/core";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { postgresOnly } from "../phone-calls/phone-call.test-support.js";
import type { TestCall, TestRow } from "./secondfire-call-order.test-support.js";
import { liveCallFixture } from "./secondfire-call-order.test-support.js";

/** About a minute for all of them, with both kinds of voice. */
const SEQUENCES = 40;
const STEPS = 30;

/** Enough sound for all the words of a line. */
const SPOKEN_MS = 250;
/** Until a device has played it, unless it comes late. */
const played = () => new Promise((resolve) => setTimeout(resolve, SPOKEN_MS + 150));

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

/** A line no other is equal to. Some of them begin `alike`. */
function line(count: number, { end = ".", alike = false } = {}) {
  const mark = [...String(count)].map((digit) => "bcdfghlmnp"[Number(digit)]).join("a");
  const words = (alike ? ["fogli"] : ["libri", "penne", "fogli", "buste"]).map(
    (word) => `${word}${mark}o`,
  );
  return `${[...(alike ? ["vorrei", "sapere", "se"] : []), ...words].join(" ")}${end}`;
}

const sentences = ({ text = "" }: { text?: string }) => text.split(/(?<=[.?]) /);

const ids = (rows: readonly { id: string }[]) => rows.map(({ id }) => id);

/** A device with the chat open, that keeps up with it as the web app and the phone do. */
class Device {
  private constructor(
    private readonly call: TestCall,
    private chat: LiveThreadSnapshot,
    /** Of its newest page, always the same. */
    private readonly size: number,
    /** No live event reaches it: it only reads the chat again. */
    readonly deaf: boolean,
    private newerCursor: number | null = null,
  ) {}

  static async open(call: TestCall, size: number, deaf = false) {
    return new Device(call, await Device.latest(call, size, null), size, deaf);
  }

  /** The newest page, as the server gives it to a chat that has the events up to `since`. */
  private static async latest(call: TestCall, size: number, since: number | null) {
    const page = await call.page(size);
    const { seq: cursor = -1, late = [] } = (await call.lastEvent(since)) ?? {};
    const older = { id: { in: late }, seq: { lt: page.olderCursor ?? 0 } };
    const placed = late.length ? await call.rows(older) : undefined;
    return { ...page, cursor, placed, run: null, activeRuns: [] } as unknown as LiveThreadSnapshot;
  }

  /** Reads the chat again and keeps what it has loaded. */
  async refresh() {
    await (await this.read(0, 0, "refresh"))();
  }

  async keepUp() {
    if (this.deaf) return;
    for (const event of await this.call.eventsAfter(this.chat.cursor ?? -1))
      this.chat = reduceThreadSnapshot<LiveThreadSnapshot>(this.chat, event)!;
  }

  /** Scrolls back by one page; says if there was one. */
  async back(size: number) {
    if (this.chat.olderCursor == null) return false;
    await (await this.readBack(size))();
    return true;
  }

  /** What is read now and shown only later, with the checks that the apps make then. */
  async read(
    size: number,
    before: number,
    reason: "back" | "jump" | "refresh",
  ): Promise<() => Promise<void>> {
    if (reason === "back") return this.readBack(size);
    const page = await this.call.page(size, before);
    const asked = this.chat;
    const read = await Device.latest(this.call, this.size, this.chat.cursor ?? null);
    const opens = reason === "jump" && page.messages.length > 0;
    return async () => {
      if (opens && readTooEarly(asked, this.chat, read))
        return (await this.read(size, before, reason))();
      if (opens) {
        const latest = threadBesidePage<Shown, LiveThreadSnapshot>(
          ...([this.chat, read, this.newerCursor] as const),
        );
        const opened = openThreadWindow<Shown, LiveThreadSnapshot>(latest, page);
        this.chat = opened.snapshot;
        this.newerCursor = opened.newerCursor;
      } else if (reason === "refresh" && (this.chat.cursor ?? -1) <= (read.cursor ?? -1))
        this.chat = mergeThreadHistory<Shown, LiveThreadSnapshot>(
          ...([this.chat, read, true, this.newerCursor] as const),
        );
    };
  }

  private async readBack(size: number) {
    const { olderCursor } = this.chat;
    const page = await this.call.page(size, olderCursor ?? 0);
    return async () => {
      if (olderCursor === null || this.chat.olderCursor !== olderCursor) return;
      this.chat = prependThreadHistoryPage<Shown, LiveThreadSnapshot>(this.chat, page)!;
    };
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

/** Something said or written. `text` is missing while it is unknown. */
interface Told {
  text?: string;
  /** A sentence of the caller. Anything else keeps two of those apart. */
  spoken?: boolean;
}

/** One made-up call, and what is true of it whatever the service reports of it. */
class Story {
  readonly log: string[] = [];
  private count = 0;
  /** Everything said or written, in the order it began. */
  private readonly told: Told[] = [];
  private talking: { text: string; id?: string; heard: number; line: Told }[] = [];
  private speaking: { text: string; id?: string; line: Told } | undefined;
  /** What this session reported with a name of its own, and can report again. */
  private named: { text: string; id: string; by: "party" | "agent" }[] = [];
  private finals: string[] = [];
  private readonly answers: {
    text: string;
    known: boolean;
    over: boolean;
    /** The sound of its whole reading, under a name. */
    sound?: number;
  }[] = [];
  private readonly lost = new Set<string>();
  private readonly asked: string[] = [];
  private spokeSinceAsking = false;
  /** What a new session says before the caller speaks is kept from them. */
  private muted = false;
  /** Lines named in this session. Every session begins with the same names. */
  private names = 0;

  constructor(
    private readonly call: TestCall,
    private readonly delegates: boolean,
    private readonly random: ReturnType<typeof dice>,
  ) {}

  get expected() {
    return this.told.flatMap(({ text }) => text ?? []);
  }

  /** Whether nobody can have heard or seen one of the answers. */
  get unread() {
    const { played } = this.call.device;
    return this.answers.some(({ known, sound }) => !known && !(sound && played.has(sound)));
  }

  /** Whether these sentences were said with nothing between them that is not the caller's. */
  saidTogether([first, ...rest]: string[]): boolean {
    return this.told.some(({ text }, index) => {
      if (text !== first) return false;
      const after = this.told.slice(index + 1).filter((told) => told.text !== undefined);
      const until = after.findIndex(({ spoken }) => !spoken);
      const together = (until < 0 ? after : after.slice(0, until)).map(({ text }) => text);
      return rest.every((sentence) => together.includes(sentence));
    });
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

  private begins(spoken = false): Told {
    const line = { spoken };
    this.told.push(line);
    return line;
  }

  /** The service's own name for a line, which it can leave out. */
  private name() {
    if (this.delegates || this.random.chance(0.1)) return undefined;
    this.names += 1;
    return `item-${this.names}`;
  }

  /** The caller begins a sentence, which the service may not report until it hears words. */
  begin(started = this.random.chance(0.6)) {
    if (this.talking.length >= 3) return false;
    // Words lost once and then said again cannot be told from a pause in them.
    const known = this.finals.filter((text) => !this.lost.has(text));
    const again = this.random.chance(0.15) && known.length > 0;
    const text = again
      ? this.random.pick(known)
      : line(this.next(), { alike: this.random.chance(0.4) });
    const talk = { text, id: this.name(), heard: 0, line: this.begins(true) };
    this.talking.push(talk);
    // With an id and no start, the service has not told of this sentence yet.
    if (started) this.start(talk.id);
    else if (!talk.id) this.recognize(talk);
    return true;
  }

  /** The call knows that the caller talks. Where voices call tools, a caption does not say it. */
  private noticed() {
    this.muted = false;
    this.spokeSinceAsking = true;
  }

  private start(id?: string) {
    this.voice.start(id);
    this.noticed();
  }

  private recognize(talk: Story["talking"][number]) {
    const words = talk.text.replace(/[.?]$/, "").split(" ");
    talk.heard = Math.min(words.length, talk.heard + this.random.pick([1, 2, 4]));
    this.voice.words(words.slice(0, talk.heard).join(" "));
    if (this.delegates) this.noticed();
  }

  /** They go on, maybe after a pause that the service takes for a new start. */
  goOn() {
    const talk = this.talking.at(-1);
    if (!talk || talk.id) return false;
    if (talk.heard && this.random.chance(0.4)) this.start();
    this.recognize(talk);
    return true;
  }

  /** Any of the open sentences is transcribed, not always the first. */
  finish() {
    if (!this.talking.length) return false;
    const talk = this.random.pick(this.talking);
    const { text, id } = talk;
    this.talking = this.talking.filter((other) => other !== talk);
    this.voice.hear(text, id);
    this.noticed();
    // A start can be reported after its transcript.
    if (id && this.random.chance(0.1)) this.start(id);
    talk.line.text = text;
    this.finals.push(text);
    if (id) this.named.push({ text, id, by: "party" });
    return true;
  }

  /** The service reports the same final transcript once more. */
  repeat() {
    if (!this.named.length) return false;
    const { text, id, by } = this.random.pick(this.named);
    if (by === "party") this.voice.hear(text, id);
    else this.voice.say(text, false, id);
    return true;
  }

  /** The final transcript never comes. */
  lose() {
    const talk = this.talking.pop();
    if (talk) this.lost.add(talk.text);
    return !!talk;
  }

  /** The voice session breaks off with what is being said, and another takes over. */
  async renew() {
    if (!this.random.chance(0.3)) return false;
    for (const { text } of this.talking) this.lost.add(text);
    this.talking = [];
    this.speaking = undefined;
    this.named = [];
    this.names = 0;
    this.muted = true;
    for (const answer of this.answers) answer.over = true;
    await this.call.renew();
    return true;
  }

  /** The voice says something of its own: a line, or while the bot works only a question. */
  speak() {
    if (this.speaking || this.given || this.voiceBusy || this.muted) return false;
    if (this.waiting) {
      if (!this.spokeSinceAsking) return false;
      const text = line(this.next(), { end: "?" });
      this.voice.sound(10);
      // It is heard only once it is known to be a question.
      this.begins().text = text;
      this.voice.say(text);
      return true;
    }
    this.speaking = { text: line(this.next()), id: this.name(), line: this.begins() };
    this.voice.sound(10, this.speaking.id);
    return true;
  }

  private get voiceBusy() {
    // The service stops the voice while the caller talks.
    return this.delegates && this.talking.length > 0;
  }

  /** Its words are transcribed, also if it was interrupted; or they are not. */
  endSpeaking() {
    if (!this.speaking || this.waiting || this.given) return false;
    const { text, id, line } = this.speaking;
    this.speaking = undefined;
    if (this.random.chance(0.2)) {
      this.start(this.name());
      return true;
    }
    this.voice.say(text, false, id);
    line.text = text;
    if (id) this.named.push({ text, id, by: "agent" });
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

  /** The voice reads out the answer, to its end or until the caller talks over it, or it stalls. */
  async readOut() {
    const { given } = this;
    if (!given || this.speaking || this.voiceBusy) return false;
    const whole = this.random.chance(0.5);
    const stalls = whole && !this.waiting && this.random.chance(0.4);
    const late = !whole && this.random.chance(0.6);
    const text = stalls ? "Un attimo." : given.text;
    const id = this.name();
    if (stalls && !this.delegates) this.begins().text = text;
    given.over = true;
    // The sound reaches the device at once, late, or only after it matters.
    this.call.device.delayMs = this.random.pick([0, 0, 0, 60, 300, 1_000]);
    // It can be interrupted before any of its sound is there.
    const ms = whole ? SPOKEN_MS : this.random.pick([60_000, 0]);
    const sound = ms ? this.voice.sound(ms, id) : undefined;
    // Without a name nobody can tell which sound was the answer.
    if (whole && !stalls && id) given.sound ??= sound;
    const ends = () => {
      if (id) this.voice.soundDone(id);
      this.voice.say(text, this.delegates, id);
    };
    if (!late) ends();
    if (whole) await played();
    if (!this.begin(true)) this.start(this.name());
    if (late) await this.answersMeanwhile(ends);
    return true;
  }

  /** The voice goes on with another line, to its end, while the one before is still to close. */
  private async answersMeanwhile(closes: () => void) {
    if (this.waiting || this.voiceBusy || this.random.chance(0.3)) return closes();
    const text = line(this.next());
    const id = this.name();
    this.voice.sound(SPOKEN_MS, id);
    this.begins().text = text;
    closes();
    if (id) this.voice.soundDone(id);
    this.voice.say(text, false, id);
    await played();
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
  ...["begin", "begin", "goOn", "goOn", "finish", "finish", "finish", "repeat", "lose", "renew"],
  ...["speak", "endSpeaking", "endSpeaking", "handOver", "answer", "answer", "readOut", "readOut"],
  "type",
] as ("begin" | "goOn" | "finish" | "repeat" | "lose" | "speak" | "endSpeaking")[];

(postgresOnly ? describe : describe.skip)("any order of a live call (PostgreSQL)", () => {
  afterEach(() => calls.endCalls());
  afterAll(() => calls.close());

  const sequences = Array.from({ length: SEQUENCES }, (_, seed) => [seed % 2 === 0, seed] as const);
  it.each(sequences)(
    "keeps what is always guaranteed (delegates: %s, seed: %s)",
    async (delegates, seed) => {
      const random = dice(seed);
      // Every tenth caller has an older app, which does not say what it played.
      const app = seed % 10 === 9 ? "older" : "new";
      const call = await calls.connect({ delegates, app });
      const story = new Story(call, delegates, random);
      const here = await Device.open(call, 100);
      let devices = [here];
      let coming: (() => Promise<void>)[] = [];
      let before: string[] = [];
      const check = async (last = false) => {
        const what = `seed ${seed}: ${story.log.join(" ")}`;
        const saved = (await call.rows()) as TestRow[];
        for (const device of devices) {
          await device.keepUp();
          // Without events it knows of the last things only once it reads the chat again.
          if (device.deaf && !last && random.chance(0.5)) continue;
          if (device.deaf) await device.refresh();
          const { shown, saved: due } = device.compare(saved);
          expect(shown, `the saved order on every device, ${what}`).toEqual(due);
        }
        const still = ids(saved).filter((id) => before.includes(id));
        expect(still, `no row moves or goes away, ${what}`).toEqual(before);
        before = ids(saved);
        for (const row of saved) {
          const together = row.role !== "user" || story.saidTogether(sentences(row));
          expect(together, `two sentences are one: ${row.text}, ${what}`).toBe(true);
        }
        const unread = await call.unread();
        // Asked only now: the device may have played an answer to its end meanwhile.
        if (story.unread) expect(unread, `unread while in doubt, ${what}`).toBe(true);
        return saved;
      };
      for (let step = 0; step < STEPS; ) {
        const happens = random.pick(HAPPENS);
        if (!(await story[happens]())) continue;
        step += 1;
        story.log.push(happens);
        await call.idle();
        const saved = await check();
        // Another device opens the chat, scrolls back, jumps to an old message or returns, and
        // what it reads for that can arrive after the next things that happen.
        const other = random.pick(devices.slice(1));
        if (random.chance(0.5)) for (const arrives of coming.splice(0)) await arrives();
        if (!other || random.chance(0.1)) {
          devices = [
            here,
            await Device.open(call, 2),
            await Device.open(call, random.pick([2, 3]), true),
          ];
          coming = [];
        } else if (random.chance(0.6)) {
          const reason = random.pick(["back", "back", "jump", "refresh"] as const);
          coming.push(await other.read(3, random.pick(saved)?.seq ?? 0, reason));
        } else if (random.chance(0.3)) await other.forward(2);
        else if (random.chance(0.4)) other.leave();
      }
      await call.hangUp();
      // The other way round: an answer that was played to its end is read.
      if (!story.unread)
        expect(await call.unread(), `read once heard, seed ${seed}: ${story.log.join(" ")}`).toBe(
          false,
        );
      for (const device of devices) device.leave();
      await check(true);
      for (const device of devices.slice(1)) while (await device.back(3));
      devices.push(await Device.open(call, 1_000));
      const saved = await check(true);
      expect(
        saved.flatMap(sentences).sort(),
        `every sentence once, seed ${seed}: ${story.log.join(" ")}`,
      ).toEqual([...story.expected].sort());
    },
    30_000,
  );
});
