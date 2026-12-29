import type { RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import { mulawLoudness } from "../voice/secondfire-mulaw.js";
import { phoneAgentVoices } from "./secondfire-phone-model.js";
import type { PhoneEnding } from "./secondfire-phone-texts.js";
import { PhoneTiming } from "./secondfire-phone-timing.js";

const BYTES_PER_MS = 8;
const VOICE_LEVEL = 400;
/** Shorter sounds are clicks. */
const SPOKE_MS = 120;
const PAUSE_MS = 300;

/** How long each kind of silence may last. Waiting that was asked for has limits of its own. */
export const PHONE_EXIT_MS = {
  /** From the opened voice to the whole introduction played, new tries included. */
  introduction: 40_000,
  /** From words that got no sound, no tool and no choice to stay silent. */
  mute: 20_000,
  /** Without a voice on the other side, not counting while ours speaks. */
  silence: 45_000,
  /** The same on hold, or while the owner thinks about a question. Music counts as a voice. */
  waiting: 120_000,
  /** How long an unanswered question to the owner counts as waiting. */
  question: 300_000,
};
export type PhoneExitTimes = typeof PHONE_EXIT_MS;

type Watched = {
  /** The agent has yet to introduce itself. */
  opening: boolean;
  onHold: () => boolean;
  end: (why: PhoneEnding) => void;
  times?: Partial<PhoneExitTimes>;
};

/**
 * Follows one call from where the phone line meets the voice. It measures waits while phone
 * agents are allowed, and closes a call carried by one that nobody can use any more.
 */
export class PhoneWatch {
  private readonly timing = phoneAgentVoices() ? new PhoneTiming() : undefined;
  private watched?: Watched;
  private times = PHONE_EXIT_MS;
  private timer?: ReturnType<typeof setInterval>;
  private openedAt = 0;
  private lastTick = 0;
  private quietMs = 0;
  private playingUntil = 0;
  private voicedMs = 0;
  private lastVoice = 0;
  private unanswered?: number;
  private questionAt = Number.NEGATIVE_INFINITY;

  /** The voice is open. Only a call carried by an agent is given `watched`. */
  opened(watched: Watched | undefined) {
    this.timing?.opened();
    if (!watched) return;
    this.watched = watched;
    this.times = { ...PHONE_EXIT_MS, ...watched.times };
    this.openedAt = this.lastTick = performance.now();
    this.timer = setInterval(() => this.check(), Math.min(1_000, this.times.mute / 4));
  }

  /** Sound from the phone. */
  caller(payload: string) {
    this.timing?.caller(payload);
    if (!this.watched) return;
    const frame = Buffer.from(payload, "base64");
    if (mulawLoudness(frame) < VOICE_LEVEL) return;
    const now = performance.now();
    if (now - this.lastVoice > PAUSE_MS) this.voicedMs = 0;
    this.voicedMs += frame.length / BYTES_PER_MS;
    this.lastVoice = now;
    if (this.voicedMs >= SPOKE_MS) this.quietMs = 0;
  }

  /** Sound sent to the phone. */
  agent(payload: string) {
    this.timing?.agent(payload);
    this.unanswered = undefined;
    this.playingUntil =
      Math.max(performance.now(), this.playingUntil) +
      Buffer.byteLength(payload, "base64") / BYTES_PER_MS;
  }

  cleared() {
    this.timing?.cleared();
    this.playingUntil = 0;
  }

  /** The line played a whole sentence of ours, and the first one is the introduction. */
  played() {
    if (!this.watched?.opening) return;
    this.watched.opening = false;
    if (this.unanswered !== undefined) this.unanswered = performance.now();
  }

  /** True when the event ended the call here. */
  event(event: RealtimeVoiceEvent): boolean {
    if (!this.watched) return false;
    if (event.type === "transcript" && event.speaker === "party") {
      // A "yes" said over our own sentence asks for nothing.
      const now = performance.now();
      if (this.watched.opening || now >= this.playingUntil) this.unanswered ??= now;
    } else if (event.type === "tool_call" || event.type === "turn_skipped") {
      this.unanswered = undefined;
      if (event.type === "tool_call" && event.name === "ask_user")
        this.questionAt = performance.now();
    } else if (event.type === "closed" && event.error) {
      this.end(this.watched.opening ? "introduction" : "lost");
      return true;
    }
    return false;
  }

  private check() {
    const { watched, times } = this;
    if (!watched) return;
    const now = performance.now();
    if (now >= this.playingUntil) this.quietMs += now - this.lastTick;
    this.lastTick = now;
    if (watched.opening) {
      if (now - this.openedAt >= times.introduction) this.end("introduction");
      return;
    }
    const waiting = watched.onHold() || now - this.questionAt < times.question;
    if (waiting) {
      if (this.quietMs >= times.waiting) this.end(watched.onHold() ? "hold" : "silence");
    } else if (this.unanswered !== undefined && now - this.unanswered >= times.mute)
      this.end("mute");
    else if (this.quietMs >= times.silence) this.end("silence");
  }

  private end(why: PhoneEnding) {
    const { watched } = this;
    this.stop();
    watched?.end(why);
  }

  private stop() {
    clearInterval(this.timer);
    this.watched = undefined;
  }

  finish() {
    this.stop();
    this.timing?.finish();
  }
}
