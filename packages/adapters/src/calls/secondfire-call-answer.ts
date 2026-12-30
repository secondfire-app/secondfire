import { randomUUID } from "node:crypto";
import type { RealtimeVoiceEvent, RealtimeVoiceSession } from "@secondfire/adapter-kit";
import type { CallLine } from "@secondfire/core";
import { CALL_CUE_AFTER_MS, callLines } from "@secondfire/core";
import { getLogger, withoutLogContext } from "@secondfire/logging";
import { isLoud } from "../voice/pcm-loudness.js";
import { LIVE_VOICE_DELEGATION_REPLIES } from "./live-voice.prompt.js";
import type { LiveVoiceFloor } from "./live-voice-floor.js";
import type { LiveVoiceModel } from "./live-voice-model.js";
import type { LiveVoiceNews } from "./live-voice-news.js";
import { repeatsLiveModel } from "./live-voice-news.js";
import type { CallHeard } from "./secondfire-call-heard.js";
import { LastWords } from "./secondfire-call-last-words.js";
import { OwnReplies } from "./secondfire-call-own-replies.js";
import type { LivePace } from "./secondfire-live-pace.js";
import {
  leftToRead,
  mayTell,
  onlyAsks,
  reads,
  saysLine,
  spokenWords,
} from "./secondfire-spoken-words.js";

/** The model already said something of its own to these words. */
const CUE_AFTER_REPLY_MS = 5_000;
/** The muted voice counts as talking for this long after its last sound. */
const MUTED_TAIL_MS = 1_500;
/** Base64 of about 15 seconds. The server's lines and a short question are well below it. */
const HELD_CHARS_MAX = 1_000_000;

/** Whether these news settle the question. A notice, or an update on the way, does not. */
export function endsQuestion({ kind }: LiveVoiceNews) {
  return kind !== "long" && kind !== "needs_user" && kind !== "aside";
}

/** The kind of device a call comes from, and nothing that tells one device from another. */
export function deviceKind(userAgent = "") {
  if (/Electron/i.test(userAgent)) return "desktop";
  if (/okhttp|Android/i.test(userAgent)) return "android";
  if (/CFNetwork|Darwin|iPhone|iPad/i.test(userAgent)) return "ios";
  return userAgent.includes("Mozilla") ? "web" : "other";
}

interface Question {
  since: number;
  approval: boolean;
}

type LastWordsHost = ConstructorParameters<typeof LastWords>;

interface CallAnswerHost {
  /** Asks the live model to say this line, for one of these questions. */
  ask(line: string, callIds: string[]): void;
  /** Gives the live model the answer to a question; without `speak` it takes it in silently. */
  answer(callId: string, text: string, speak: boolean, optional?: boolean): void;
  /** What the live model says of itself. */
  session(): Pick<RealtimeVoiceSession, "language" | "speaksOncePerCall"> | undefined;
  /** Runs `say` when it would not talk over anyone, if `stillTrue` then. */
  whenFree(say: () => void, stillTrue: () => boolean, direct?: boolean): void;
  /** The voice is talking without being heard, for this long; 0 when it stopped. */
  muted(ms: number): void;
  /** The caller said goodbye and the call is about to end. */
  leaving(): boolean;
  /** Whether the device played all of this sound. */
  played: ConstructorParameters<typeof OwnReplies>[0];
}

/**
 * Keeps the live voice from answering a question before the bot has. While a question waits, the
 * voice's sound is held until its words are known. Then only three things are heard: a line the
 * server asked for, one short question to the caller, and the reading of what the bot wrote.
 * Anything else, such as a guess or a denial, reaches neither the device nor the chat.
 */
class CallAnswer {
  provider?: string;
  device?: string;
  /** The caller's words that nobody took care of yet. */
  lastWords?: LastWords;
  private language?: string;
  private locale?: string | null;
  private readonly key = randomUUID();
  private readonly started = performance.now();
  private readonly pending = new Map<string, Question>();
  private delegated = false;
  private held: RealtimeVoiceEvent[] = [];
  private heldChars = 0;
  /** What is held has words in it, and not only the quiet after the last ones. */
  private heldSpeech = false;
  /** The model is about to read what it was given, or reads it now. */
  private reading = false;
  /** What is left of the last thing it was given to read, to know it after an interruption. */
  private given = { words: [] as string[], read: true };
  /** An answer waits for its turn to be said, so no line comes before it. */
  private answerReady = false;
  private asked: CallLine | undefined;
  private cued = false;
  private cueTimer: ReturnType<typeof setTimeout> | undefined;
  private cueTurn = 0;
  /** The caller spoke since the last question was handed over. */
  private callerSpoke = false;
  private readonly replies: OwnReplies;

  constructor(
    private readonly host: CallAnswerHost,
    readonly pace?: LivePace,
  ) {
    this.replies = new OwnReplies(host.played);
  }

  /** `language`: chosen for the call. `locale`: of the caller's app. */
  speaks(language: string | undefined, locale?: string | null) {
    this.language = language;
    this.locale = locale;
  }

  /** The server's lines, in the language the voice speaks. */
  private get lines() {
    return callLines(this.language, this.host.session()?.language, this.locale);
  }

  begin(id: string, nonce?: string) {
    if (nonce) this.pace?.begin(id, nonce);
    this.delegated = true;
    this.pending.set(id, { since: performance.now(), approval: false });
    const replied = this.replies.begin(id);
    this.callerSpoke = false;
    // Words of an answer already heard say nothing about the new question.
    if (this.given.read) this.given.words = [];
    if (replied) this.cued = true;
    this.cueIn(replied ? CUE_AFTER_REPLY_MS : CALL_CUE_AFTER_MS);
  }

  /** Whether the caller may have heard this result from the model already. */
  known(id: string, result: string) {
    return !this.heldSpeech && this.replies.known(id, result);
  }

  /** This sound of the model went on to the device. */
  sent(payload: string, seq?: number) {
    this.replies.sent(payload, seq);
  }

  /** No more news about this question can come. */
  settled(id: string) {
    this.replies.settled(id);
  }

  get waiting() {
    return this.pending.size > 0 && !this.reading;
  }

  keepLastWords(record: LastWordsHost[0], handOver: LastWordsHost[1]) {
    this.lastWords = new LastWords(record, handOver, this);
  }

  /** Not even the server's lines are heard now. */
  get silent() {
    return this.waiting && !!this.host.session()?.speaksOncePerCall;
  }

  /** What of this event goes on to the call. `marks`: the model says which lines are results. */
  accept(event: RealtimeVoiceEvent, marks = false): RealtimeVoiceEvent[] {
    this.lastWords?.follow(event);
    switch (event.type) {
      case "speech_started":
      case "party_speaking":
        this.callerSpeaks();
        // The provider cut its own reply off, so what was held of it will never end.
        if (event.type === "speech_started") {
          this.drop();
          this.replies.interrupted();
        }
        if (event.type === "speech_started" || !event.late) this.replies.callerSpeaks();
        return [event];
      case "closed":
        this.drop();
        return [event];
      case "audio":
        if (this.waiting) {
          this.hold(event);
          return [];
        }
        return [event];
      case "transcript":
        if (event.speaker === "agent") {
          this.replies.lineEnded();
          return this.judge(event, marks);
        }
        this.callerSpeaks();
        this.replies.callerSaid();
        this.pace?.heard();
        // One already on its way answers these words too.
        if (this.pending.size && !this.cueTimer) this.cueIn(CALL_CUE_AFTER_MS);
        return [event];
      default:
        return [event];
    }
  }

  private judge(
    event: Extract<RealtimeVoiceEvent, { type: "transcript" }>,
    marks: boolean,
  ): RealtimeVoiceEvent[] {
    const line = this.lineIn(spokenWords(event.text));
    if (line) {
      this.cued = true;
      this.asked = undefined;
      this.stopCue();
      // Only a reply to the caller belongs in the chat next to their words.
      return this.pass({ ...event, relayed: line === "wait" });
    }
    const { given } = this;
    const due = this.reading && !marks && !given.read;
    // “One moment” before the answer is a line of its own.
    const own = due && !event.relayed && !mayTell(event.text, given.words);
    const result =
      reads(event.text, given.words) || (!given.read && (event.relayed || (due && !own)));
    if (result && (!given.read || this.waiting)) {
      given.read = true;
      given.words = leftToRead(event.text, given.words);
      this.reading = false;
      // A tool-based model does not mark report transcripts. The bot already wrote the result.
      return this.pass(marks ? event : { ...event, relayed: true });
    }
    if (own) {
      // It was let through already, and the reading is still to come.
      this.reading = !this.pending.size;
      return this.pass(event);
    }
    if (!this.pending.size) return this.pass(event);
    if (this.callerSpoke && onlyAsks(event.text)) {
      this.stopCue();
      return this.pass(event);
    }
    // Nobody heard it, and the model takes it for said.
    this.drop(event.text);
    return [];
  }

  /**
   * `text`: what the bot wrote, without the instructions around it. `final`: the bot is done with
   * this question. A notice about it leaves it open.
   */
  delivered(
    id: string,
    text: string,
    spoken: boolean,
    outcome?: LiveVoiceNews["kind"] | "farewell",
    final = true,
  ) {
    const question = this.pending.get(id);
    if (!question && !outcome) return;
    this.pace?.delivered(id, spoken, final, outcome === "answer");
    if (spoken) {
      this.drop();
      this.stopCue();
      this.reading = true;
      this.given = { words: spokenWords(text), read: false };
    }
    if (outcome === "needs_user" && question) question.approval = true;
    if (final) {
      this.answerReady = false;
      this.pending.delete(id);
    }
    if (!this.pending.size) {
      this.stopCue();
      this.cued = false;
    }
    this.report(outcome ?? (spoken ? "reply" : "joined"), question?.since ?? this.started);
  }

  /** Gives the model `said`, in the instructions of `text` if any, and opens the voice for it. */
  answer = (
    id: string,
    said: string,
    spoken: boolean,
    outcome?: Parameters<CallAnswer["delivered"]>[3],
    final?: boolean,
    text = said,
    optional = false,
  ) => {
    this.delivered(id, said, spoken, outcome, final);
    this.host.answer(id, text, spoken, optional);
  };

  /** Handles news the model is not given: a line of the server says it, or the model already has. */
  skips(id: string, news: LiveVoiceNews, delegations?: { acknowledged: boolean }): boolean {
    if (news.kind === "long") {
      this.cue();
      return true;
    }
    // Not even silently: the model can decide to say what it only had to know.
    if (!delegations || !repeatsLiveModel(news, delegations.acknowledged)) return false;
    this.delivered(id, "", false, news.kind);
    return true;
  }

  /** The bot's answer is there and is said as soon as nobody is talking. */
  ready(id?: string) {
    this.answerReady = true;
    this.stopCue();
    if (id) this.pace?.ready(id);
  }

  /** Asks for a line now, also when the caller has not spoken again. */
  cue(line?: CallLine) {
    this.stopCue();
    const turn = this.cueTurn;
    const direct =
      !!this.pace?.direct &&
      !line &&
      !this.host.leaving() &&
      ![...this.pending.values()].some((q) => q.approval);
    const due = () =>
      this.waiting &&
      !this.answerReady &&
      turn === this.cueTurn &&
      (!direct || !!this.pace?.canPlay);
    if (!due()) return;
    this.host.whenFree(
      () => {
        if (direct) {
          this.cued = true;
          this.pace?.play(this.lines.wait);
          return;
        }
        this.asked =
          line ??
          (this.host.leaving()
            ? "goodbye"
            : [...this.pending.values()].some(({ approval }) => approval)
              ? "approval"
              : this.cued
                ? "still"
                : "wait");
        this.cued = true;
        if (this.asked === "wait" || this.asked === "still") this.pace?.fallback();
        this.host.ask(this.lines[this.asked], [...this.pending.keys()]);
      },
      due,
      direct,
    );
  }

  /** Says goodbye if the voice is shut, and gives the time to say it before the call ends. */
  goodbye(): number {
    if (!this.waiting) return 1_500;
    this.cue("goodbye");
    return 3_500;
  }

  /** Has the server's goodbye said instead, when the model's own would not be heard. */
  orGoodbye(answer: (callId: string, text: string, speak: boolean) => void): typeof answer {
    return (callId, text, speak) => {
      if (this.waiting && text === LIVE_VOICE_DELEGATION_REPLIES.sayGoodbye) this.cue("goodbye");
      else answer(callId, text, speak);
    };
  }

  end(error: boolean) {
    this.stopCue();
    this.report(error ? "error" : this.pending.size ? "pending" : "ended", this.started);
  }

  private callerSpeaks() {
    this.pace?.cancel("caller");
    this.callerSpoke = true;
    // What the model says next can be about their new words. The result is still known by its text.
    this.reading = false;
  }

  private lineIn(words: string[]): CallLine | undefined {
    if (this.asked) return saysLine(words, this.lines[this.asked]) ? this.asked : undefined;
    // The model may say it before the server asks, still only once.
    return this.waiting && !this.cued && saysLine(words, this.lines.wait) ? "wait" : undefined;
  }

  private hold(event: RealtimeVoiceEvent & { type: "audio" }) {
    this.host.muted(MUTED_TAIL_MS);
    if (this.heldChars > HELD_CHARS_MAX) return;
    this.heldChars += event.payload.length;
    this.heldSpeech ||= isLoud(Buffer.from(event.payload, "base64"));
    this.held.push(event);
    if (this.heldChars > HELD_CHARS_MAX) this.held = [];
  }

  private release() {
    const { held } = this;
    this.heldSpeech = false;
    this.drop();
    return held;
  }

  private pass(event: RealtimeVoiceEvent) {
    return [...this.release(), event];
  }

  /** `text`: the words of what was held, if they are known. */
  private drop(text?: string) {
    if (this.heldSpeech) this.replies.unheard(text);
    this.heldSpeech = false;
    this.held = [];
    this.heldChars = 0;
    this.host.muted(0);
  }

  private cueIn(ms: number) {
    this.stopCue();
    this.cueTimer = setTimeout(() => this.cue(), ms);
  }

  private stopCue() {
    clearTimeout(this.cueTimer);
    this.cueTimer = undefined;
    this.cueTurn += 1;
  }

  private report(outcome: string, start: number) {
    withoutLogContext(() =>
      getLogger().info("voice.call", {
        key: this.key,
        mode: "live",
        provider: this.provider,
        device: this.device,
        delegated: this.delegated,
        outcome,
        elapsedMs: Math.round(performance.now() - start),
      }),
    );
  }
}

/** The hold of one call. Its model and its open requests exist only once the call is set up. */
export function callAnswer(
  floor: LiveVoiceFloor,
  device: string | undefined,
  now: () => {
    model?: Pick<LiveVoiceModel, "say" | "answer" | "session">;
    delegations?: { leaving: boolean };
    heard?: Pick<CallHeard, "playedWhole">;
  },
  pace?: LivePace,
) {
  const reply = new CallAnswer(
    {
      ask: (line, callIds) => now().model?.say(line, callIds),
      answer: (callId, text, speak, optional) => now().model?.answer(callId, text, speak, optional),
      session: () => now().model?.session,
      whenFree: (say, stillTrue, direct) =>
        floor.speak({ say, unprompted: false, stillTrue, direct }),
      muted: (ms) => floor.modelMuted(ms),
      leaving: () => !!now().delegations?.leaving,
      played: (sound) => !!now().heard?.playedWhole(sound),
    },
    pace,
  );
  reply.device = device;
  return reply;
}
