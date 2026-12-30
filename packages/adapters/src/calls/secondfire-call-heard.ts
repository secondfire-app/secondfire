import type { RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import { LIVE_VOICE_SILENT_MS } from "@secondfire/contracts/voice-live";
import { audioMs } from "../voice/pcm-duration.js";
import type { LiveVoiceNews } from "./live-voice-news.js";
import { spokenWords } from "./secondfire-spoken-words.js";

type Sound = Extract<RealtimeVoiceEvent, { type: "audio" }>;

/** A player starts this much behind what it was sent. */
const PLAYER_LEAD_MS = 100;
/** A lost device is noticed this long after it fell silent, and what it was sent is in doubt. */
const NOTICED_MS = LIVE_VOICE_SILENT_MS + 500;
/** Nobody speaks faster, so less sound than this was not all of the words. */
const WORD_MIN_MS = 60;
/** So few words can be in any sentence. They count only as a line of their own. */
const FEW_WORDS = 2;

/** An answer the voice was given to read. */
interface Answer {
  messageId: string;
  words: string[];
  /** A line of the voice began since. */
  begun: boolean;
}

/** One line of the voice, under the name the service gives to both its sound and its words. */
interface Line {
  answer: Answer;
  /** Chunks of sound the service made that did not go on to the device, or not yet. */
  kept: number;
  soundMs: number;
  /** When the device has played what it was sent of it. */
  until: number;
  /** The service said that this was all of its sound. */
  complete: boolean;
  words?: string[];
}

const all = (words: string[]) => ` ${words.join(" ")} `;

/** Whether this line said the whole answer, and all of its sound went to the device. */
function proves({ answer, kept, soundMs, complete, words }: Line): boolean {
  if (!complete || kept || !words || soundMs < answer.words.length * WORD_MIN_MS) return false;
  return answer.words.length <= FEW_WORDS
    ? all(words) === all(answer.words)
    : all(words).includes(all(answer.words));
}

/**
 * Which messages of the bot the caller heard. The one proof is a line of the voice that has the
 * answer in its words and its own sound played to the end, without a break. Sound and words belong
 * together only by the name the service gives them, so a service that names no lines proves
 * nothing. After an interruption, a lost connection or anything else in doubt the message stays
 * unread.
 */
export class CallHeard {
  readonly messages = new Set<string>();
  private given: Answer | undefined;
  /** By the service's name for them; no line for one that can prove nothing any more. */
  private readonly lines = new Map<string, Line | undefined>();
  /** Proven answers that the device still plays. */
  private playing: { messageId: string; until: number }[] = [];
  private playsUntil = 0;
  private away = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<unknown> = Promise.resolve();

  constructor(
    /** Saves that more of `messages` were heard. */
    private readonly save: () => Promise<unknown>,
  ) {}

  /** The voice got this news to say. */
  give(news: LiveVoiceNews): void {
    const messageId = "messageId" in news ? news.messageId : undefined;
    const words = "text" in news ? spokenWords(news.text) : [];
    this.given = messageId && words.length ? { messageId, words, begun: false } : undefined;
  }

  /** The service made this sound. It can be held back, or never go on to the device. */
  made({ itemId }: Sound): void {
    const { given } = this;
    if (given) given.begun = true;
    if (!itemId) return;
    if (!this.lines.has(itemId)) {
      const line = { kept: 0, soundMs: 0, until: 0, complete: false };
      this.lines.set(itemId, given && !this.away ? { answer: given, ...line } : undefined);
    }
    const line = this.lines.get(itemId);
    if (line) line.kept += 1;
  }

  /** This sound goes on to the device. */
  sound({ itemId, payload, pauseMs = 0 }: Sound): void {
    const ms = audioMs(payload);
    this.playsUntil = Math.max(Date.now(), this.playsUntil) + pauseMs + ms;
    this.change(itemId, (line) => {
      line.kept -= 1;
      line.soundMs += ms;
      line.until = this.playsUntil;
    });
  }

  /** The service made all of the line's sound. */
  complete(itemId: string): void {
    this.change(itemId, (line) => {
      line.complete = true;
    });
  }

  /** The line is transcribed. */
  says(text: string, itemId?: string): void {
    this.change(itemId, (line) => {
      line.words = spokenWords(text);
    });
  }

  /** The device stops what it plays, as when the caller speaks. */
  cut(): void {
    this.settle(PLAYER_LEAD_MS);
    this.doubt();
    this.playsUntil = 0;
  }

  /** Nobody can tell any more whether what the voice said until now is played to its end. */
  doubt(): void {
    clearTimeout(this.timer);
    this.playing = [];
    this.forget();
    for (const itemId of this.lines.keys()) this.lines.set(itemId, undefined);
  }

  /** The session broke off. Another one names its lines afresh. */
  reset(): void {
    this.forget();
    this.lines.clear();
  }

  /** The device is out of reach: what it plays is not known. */
  leave(): void {
    this.away = true;
    this.doubt();
  }

  /** It is back, and plays only now what it missed for this long. */
  back(replayMs: number): void {
    this.away = false;
    this.playsUntil = Math.max(Date.now(), this.playsUntil) + replayMs;
  }

  /** The device had nothing to play for this long, by its own account. */
  gap(ms: unknown): void {
    if (typeof ms !== "number" || !(ms > 0)) return;
    this.playsUntil += ms;
    for (const line of [...this.lines.values(), ...this.playing]) if (line) line.until += ms;
    this.wait();
  }

  /** The call is over. `lost`: the device went away without hanging up. */
  async end(lost: boolean): Promise<void> {
    this.settle(lost ? NOTICED_MS : PLAYER_LEAD_MS);
    this.doubt();
    await this.saving;
  }

  private change(itemId: string | undefined, by: (line: Line) => void): void {
    const line = itemId ? this.lines.get(itemId) : undefined;
    if (!itemId || !line) return;
    by(line);
    if (!proves(line)) return;
    this.lines.set(itemId, undefined);
    const { messageId } = line.answer;
    this.playing.push({ messageId, until: line.until });
    if (this.given === line.answer) this.given = undefined;
    this.wait();
  }

  /** An answer whose reading broke off is not known from what comes later. */
  private forget(): void {
    if (this.given?.begun) this.given = undefined;
  }

  private wait(): void {
    clearTimeout(this.timer);
    if (!this.playing.length) return;
    const next = Math.min(...this.playing.map(({ until }) => until)) + NOTICED_MS;
    this.timer = setTimeout(
      () => {
        this.settle(NOTICED_MS);
        this.wait();
      },
      Math.max(0, next - Date.now()),
    );
  }

  /** Takes what the device played to its end at least `ms` ago as heard. */
  private settle(ms: number): void {
    const over = this.playing.filter(({ until }) => Date.now() >= until + ms);
    if (!over.length) return;
    this.playing = this.playing.filter((answer) => !over.includes(answer));
    for (const { messageId } of over) this.messages.add(messageId);
    this.saving = this.saving.then(this.save);
  }
}
