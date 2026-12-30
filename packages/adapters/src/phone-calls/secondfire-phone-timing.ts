import { getLogger } from "@secondfire/logging";
import { mulawLoudness } from "../voice/secondfire-mulaw.js";

const BYTES_PER_MS = 8;
const VOICE_LEVEL = 400;
/** Shorter sounds are clicks and coughs. */
const SPOKE_MS = 120;
const PAUSE_MS = 300;

type Stage = "opened" | "first_sound" | "reply" | "stop";

const middle = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1];

/**
 * How long a call makes the other person wait, for any voice engine. Measured where the phone
 * line meets the engine: it keeps durations only, never sound, words or who is on the call.
 */
export class PhoneTiming {
  private readonly startedAt = performance.now();
  private readonly measured: Record<Stage, number[]> = {
    opened: [],
    first_sound: [],
    reply: [],
    stop: [],
  };
  private playingUntil = 0;
  private voicedMs = 0;
  private voiceBegan = 0;
  private lastVoice = 0;
  private waiting = false;

  constructor(
    private readonly report = (stage: string, fields: Record<string, number>) =>
      getLogger().info("phone_call.timing", { stage, ...fields }),
  ) {}

  private add(stage: Stage, ms: number) {
    const rounded = Math.round(ms);
    this.measured[stage].push(rounded);
    this.report(stage, { ms: rounded });
  }

  opened() {
    this.add("opened", performance.now() - this.startedAt);
  }

  /** A frame from the phone. The end of a phrase is its last frame with a voice in it. */
  caller(payload: string) {
    const frame = Buffer.from(payload, "base64");
    if (mulawLoudness(frame) < VOICE_LEVEL) return;
    const now = performance.now();
    if (now - this.lastVoice > PAUSE_MS) {
      this.voicedMs = 0;
      this.voiceBegan = now;
    }
    this.voicedMs += frame.length / BYTES_PER_MS;
    this.lastVoice = now;
    if (this.voicedMs >= SPOKE_MS) this.waiting = true;
  }

  /** Sound sent to the phone. */
  agent(payload: string) {
    const now = performance.now();
    if (!this.measured.first_sound.length) this.add("first_sound", now - this.startedAt);
    // A phrase said over the voice and left unanswered is not what the next reply answers.
    else if (this.waiting && this.lastVoice >= this.playingUntil)
      this.add("reply", now - this.lastVoice);
    if (now >= this.playingUntil) this.waiting = false;
    this.playingUntil =
      Math.max(now, this.playingUntil) + Buffer.byteLength(payload, "base64") / BYTES_PER_MS;
  }

  /** The line was cleared, because the person spoke over the voice. */
  cleared() {
    const now = performance.now();
    // An engine can stop before the voice has lasted long enough to count as a phrase.
    const spoke = this.waiting || (this.voicedMs > 0 && now - this.lastVoice <= PAUSE_MS);
    if (now < this.playingUntil && spoke) this.add("stop", now - this.voiceBegan);
    this.playingUntil = 0;
  }

  finish() {
    const { reply, stop } = this.measured;
    if (!reply.length && !stop.length) return;
    this.report("summary", {
      replies: reply.length,
      ...(reply.length && { replyMedianMs: middle(reply)!, replyMaxMs: Math.max(...reply) }),
      stops: stop.length,
      ...(stop.length && { stopMedianMs: middle(stop)!, stopMaxMs: Math.max(...stop) }),
    });
  }
}
