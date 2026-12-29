import { LIVE_VOICE_SILENT_MS } from "@secondfire/contracts/voice-live";
import { audioMs } from "../voice/pcm-duration.js";
import type { LiveVoiceNews } from "./live-voice-news.js";
import { spokenWords } from "./secondfire-spoken-words.js";

/** A lost device is noticed this long after it fell silent, and what it was sent is in doubt. */
const NOTICED_MS = LIVE_VOICE_SILENT_MS + 500;
/** Nobody speaks faster, so less sound than this was not all of the words. */
const WORD_MIN_MS = 60;
/** So few words can be in any sentence. They count only as a line of their own. */
const FEW_WORDS = 2;

interface Given {
  messageId: string;
  words: string[];
  /** What the voice said since, without a break. */
  said: string[];
  soundMs: number;
  read: boolean;
}

/**
 * Which messages of the bot the caller heard: every word of it was in the voice's own transcript,
 * with sound of its own, and played to the end on a device in reach. A summary, another sentence
 * or a service that only says it read the answer is no proof, and the message stays unread.
 */
export class CallHeard {
  readonly messages = new Set<string>();
  private given: Given | undefined;
  /** Sound of the line that has no transcript yet. */
  private lineMs = 0;
  private playsUntil = 0;
  private away = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<unknown> = Promise.resolve();

  constructor(
    /** Saves that one more of `messages` was heard. */
    private readonly save: () => Promise<unknown>,
  ) {}

  /** The voice got this news to say. */
  give(news: LiveVoiceNews): void {
    this.settle();
    const messageId = "messageId" in news ? news.messageId : undefined;
    const words = "text" in news ? spokenWords(news.text) : [];
    this.given =
      messageId && words.length
        ? { messageId, words, said: [], soundMs: 0, read: false }
        : undefined;
    this.lineMs = 0;
  }

  sound(payload: string): void {
    const ms = audioMs(payload);
    this.playsUntil = Math.max(Date.now(), this.playsUntil) + ms;
    this.lineMs += ms;
    this.wait();
  }

  /** The voice's line is transcribed. */
  says(text: string): void {
    const { given, lineMs } = this;
    this.lineMs = 0;
    if (!given || given.read || !lineMs) return;
    const line = spokenWords(text);
    given.said.push(...line);
    given.soundMs += lineMs;
    const all = (words: string[]) => ` ${words.join(" ")} `;
    const few = given.words.length <= FEW_WORDS;
    given.read =
      given.soundMs >= given.words.length * WORD_MIN_MS &&
      (few ? all(line) === all(given.words) : all(given.said).includes(all(given.words)));
    this.wait();
  }

  /** The caller began to speak, which stops the voice. */
  cut(): void {
    this.settle();
    if (this.given) Object.assign(this.given, { said: [], soundMs: 0, read: false });
    this.lineMs = 0;
    this.playsUntil = 0;
  }

  /** The device is out of reach: what it played is not known. */
  leave(): void {
    this.away = true;
  }

  /** It is back, and plays what it missed for this long, or not all of it. */
  back({ replayMs, missedMs }: { replayMs: number; missedMs: number }): void {
    this.away = false;
    if (missedMs > replayMs) this.given = undefined;
    this.playsUntil = Math.max(Date.now(), this.playsUntil) + replayMs;
    this.wait();
  }

  /** The call is over. `lost`: the device went away without hanging up. */
  async end(lost: boolean): Promise<void> {
    clearTimeout(this.timer);
    if (!lost || Date.now() >= this.playsUntil + NOTICED_MS) this.settle();
    this.given = undefined;
    await this.saving;
  }

  private wait(): void {
    clearTimeout(this.timer);
    if (!this.given?.read) return;
    const left = this.playsUntil + NOTICED_MS - Date.now();
    this.timer = setTimeout(() => this.settle(), Math.max(0, left));
  }

  private settle(): void {
    if (this.away || !this.given?.read || Date.now() < this.playsUntil) return;
    clearTimeout(this.timer);
    this.messages.add(this.given.messageId);
    this.given = undefined;
    this.saving = this.saving.then(this.save);
  }
}
