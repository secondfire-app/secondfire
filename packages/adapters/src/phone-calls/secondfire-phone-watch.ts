import type {
  PhoneAgentSession,
  PhoneMediaEvent,
  RealtimeVoiceEvent,
  RealtimeVoiceSession,
} from "@secondfire/adapter-kit";
import { mulawLoudness } from "../voice/secondfire-mulaw.js";
import { phoneAgentVoices } from "./secondfire-phone-model.js";
import type { PhoneLine } from "./secondfire-phone-notice.js";
import { PhoneNotice } from "./secondfire-phone-notice.js";
import { PHONE_STILL_THERE } from "./secondfire-phone-opening.prompt.js";
import type { PhoneEnding } from "./secondfire-phone-texts.js";
import { PhoneTiming } from "./secondfire-phone-timing.js";

const BYTES_PER_MS = 8;
const VOICE_LEVEL = 400;
/** Shorter sounds are clicks. */
const SPOKE_MS = 120;
const PAUSE_MS = 300;
/** Someone who paused less than this long ago is still talking. */
const TALKING_MS = 2_000;

/** How long each kind of silence may last. Waiting that was asked for has limits of its own. */
export const PHONE_EXIT_MS = {
  /** From when it is due to the whole introduction played, new tries included. */
  introduction: 40_000,
  /** From their last finished sentence, when it got no sound, no tool and no chosen silence. */
  mute: 20_000,
  /** Without a voice on the other side, not counting while ours speaks. */
  silence: 45_000,
  /**
   * The same when the silence was agreed: on hold, while they look something up, or while the
   * owner thinks about a question. Music counts as a voice.
   */
  waiting: 120_000,
  /** After such a silence the voice asks whether they are still there, and waits this long. */
  asked: 15_000,
  /** How long an unanswered question to the owner counts as waiting. */
  question: 300_000,
};
export type PhoneExitTimes = typeof PHONE_EXIT_MS;

type Watched = Pick<PhoneLine, "streamId" | "mark" | "save" | "wait"> & {
  agent: PhoneAgentSession;
  session: RealtimeVoiceSession;
  onHold: () => boolean;
  /** They have heard the introduction. Its `text` is what the provider says was said. */
  introduced: (itemId: string, text: string | undefined) => void;
  end: (why: PhoneEnding) => void;
  times?: Partial<PhoneExitTimes>;
};

/**
 * Follows one call from where the phone line meets the voice. It measures waits while phone
 * agents are allowed, and closes a call carried by one that nobody can use any more.
 */
export class PhoneWatch {
  private readonly timing = phoneAgentVoices() ? new PhoneTiming() : undefined;
  private watched?: Watched & { notice: PhoneNotice };
  private times = PHONE_EXIT_MS;
  private timer?: ReturnType<typeof setInterval>;
  private introducingSince = 0;
  private lastTick = 0;
  private quietMs = 0;
  private playingUntil = 0;
  private voicedMs = 0;
  private lastVoice = 0;
  private unanswered?: number;
  private agreed = false;
  /** Whoever listened went to fetch somebody. The line is on hold, though nobody said so. */
  private left = false;
  private asked = false;
  private questionAt = Number.NEGATIVE_INFINITY;

  /** The voice is open. Only a call carried by an agent is given `watched`. */
  opened(watched: Watched | undefined) {
    this.timing?.opened();
    if (!watched) return;
    const { agent, session, introduced } = watched;
    const notice = new PhoneNotice(
      {
        ...watched,
        again: () => session.introduce?.(),
        told: (itemId) => {
          // What they said over it can be answered from now on.
          if (this.unanswered !== undefined) this.unanswered = performance.now();
          introduced(itemId, session.introduced?.());
        },
      },
      agent.opening?.listener === "new",
    );
    this.watched = { ...watched, notice };
    this.left = agent.opening?.listener === "left";
    this.times = { ...PHONE_EXIT_MS, ...watched.times };
    this.introducingSince = this.lastTick = performance.now();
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
    if (this.voicedMs < SPOKE_MS) return;
    this.quietMs = 0;
    this.asked = false;
  }

  /** Sound sent to the phone. */
  agent(payload: string, itemId?: string) {
    this.timing?.agent(payload);
    const notice = this.watched?.notice;
    notice?.sound(payload, itemId);
    // The introduction answers nothing they said.
    if (!notice?.saying) this.unanswered = undefined;
    // Asking whether they are still there does not end the silence it asks about.
    if (!this.asked) this.agreed = false;
    this.playingUntil =
      Math.max(performance.now(), this.playingUntil) +
      Buffer.byteLength(payload, "base64") / BYTES_PER_MS;
  }

  cleared() {
    this.timing?.cleared();
    this.watched?.notice.cleared();
    this.playingUntil = 0;
  }

  /** True when the line confirmed the introduction, which is not a sentence like the others. */
  played(event: Extract<PhoneMediaEvent, { type: "playback" }>) {
    return this.watched?.notice.played(event) ?? false;
  }

  /** Someone else may be listening from here on. Nothing may be done before it is on record. */
  async forget() {
    await this.watched?.notice.forget();
  }

  /** True when the event was for this alone, or ended the call here. */
  event(event: RealtimeVoiceEvent): boolean {
    if (!this.watched) return false;
    const { notice } = this.watched;
    if (event.type === "introduction") {
      if (event.sound) notice.complete(event.sound);
      else {
        this.left = false;
        notice.begins();
        this.introducingSince = performance.now();
      }
      return true;
    }
    if (event.type === "listener_left") {
      this.left = true;
      this.unanswered = undefined;
      notice.left();
      return true;
    }
    if (event.type === "transcript" && event.speaker === "party") {
      this.agreed = false;
      // A "yes" said over our own sentence asks for nothing.
      const now = performance.now();
      if (notice.saying || now >= this.playingUntil) this.unanswered = now;
    } else if (event.type === "tool_call" || event.type === "turn_skipped") {
      this.unanswered = undefined;
      this.agreed = event.type === "turn_skipped";
      if (event.type === "tool_call" && event.name === "ask_user")
        this.questionAt = performance.now();
    } else if (event.type === "closed" && event.error) {
      this.end(notice.saying ? "introduction" : "lost");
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
    if (watched.notice.saying) {
      if (now - this.introducingSince >= times.introduction) this.end("introduction");
      return;
    }
    if (this.left || watched.onHold()) {
      if (this.quietMs >= times.waiting) this.end("hold");
    } else if (this.agreed || now - this.questionAt < times.question) {
      if (this.quietMs < times.waiting) return;
      if (this.asked) {
        if (this.quietMs >= times.waiting + times.asked) this.end("silence");
        return;
      }
      this.asked = true;
      watched.session.instruct(PHONE_STILL_THERE);
    } else if (this.ignored(now)) this.end("mute");
    else if (this.quietMs >= times.silence) this.end("silence");
  }

  /** Their last finished sentence got nothing back, and they are not in the middle of another. */
  private ignored(now: number) {
    if (this.unanswered === undefined) return false;
    const since = now - this.unanswered;
    const talking = this.voicedMs >= SPOKE_MS && now - this.lastVoice < TALKING_MS;
    return since >= (talking ? this.times.waiting : this.times.mute);
  }

  private end(why: PhoneEnding) {
    const { watched } = this;
    this.stop();
    watched?.end(why);
  }

  private stop() {
    clearInterval(this.timer);
    this.watched?.notice.finish();
    this.watched = undefined;
  }

  finish() {
    this.stop();
    this.timing?.finish();
  }
}
