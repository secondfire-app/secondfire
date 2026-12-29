import { LIVE_VOICE_SILENT_MS } from "@secondfire/contracts/voice-live";
import { audioMs } from "../voice/pcm-duration.js";
import { LIVE_VOICE_DELEGATION_REPLIES } from "./live-voice.prompt.js";
import type { LiveVoiceNews } from "./live-voice-news.js";

/** A lost device is noticed this long after it fell silent, and what it was sent is in doubt. */
const NOTICED_MS = LIVE_VOICE_SILENT_MS + 500;

/**
 * Which messages of the bot the caller heard in full: given whole to the voice, read out, and
 * played to the end on a device in reach. Those are read; one that was cut off is not.
 */
export class CallHeard {
  readonly messages = new Set<string>();
  /** What the voice was given; `sounded`: it is audible, `read`: these were its words. */
  private given: { messageId: string; text: object; sounded: boolean; read: boolean } | undefined;
  private playsUntil = 0;
  private away = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<unknown> = Promise.resolve();

  constructor(
    /** Saves that one more of `messages` was heard. */
    private readonly save: () => Promise<unknown>,
  ) {}

  /**
   * The voice got this news to say, as `said`. What is cut short is left to read. `text`: names
   * that text, since the voice is also given others.
   */
  give(news: LiveVoiceNews, said: string, text: object): void {
    this.settle();
    const messageId = "messageId" in news ? news.messageId : undefined;
    const whole = messageId && !said.endsWith(LIVE_VOICE_DELEGATION_REPLIES.restInChat);
    this.given = whole ? { messageId, text, sounded: false, read: false } : undefined;
  }

  sound(payload: string): void {
    this.playsUntil = Math.max(Date.now(), this.playsUntil) + audioMs(payload);
    if (this.given) this.given.sounded = true;
    this.wait();
  }

  /** The voice's line was this text it had been given. */
  readOut(text: object): void {
    if (this.given?.sounded && this.given.text === text) this.given.read = true;
    this.wait();
  }

  /** The caller began to speak, which stops the voice. */
  cut(): void {
    this.settle();
    if (this.given) Object.assign(this.given, { sounded: false, read: false });
    this.playsUntil = 0;
  }

  /** The device is out of reach: what it played is not known. */
  leave(): void {
    this.away = true;
  }

  /** It is back, and plays what it missed for this long, or is told about it another way. */
  back({ replayMs, unheard }: { replayMs: number; unheard?: string }): void {
    this.away = false;
    if (unheard !== undefined) this.given = undefined;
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
