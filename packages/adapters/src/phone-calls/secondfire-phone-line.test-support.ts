import { EventEmitter } from "node:events";
import { deferred } from "@secondfire/core/test-async";
import {
  lettersIn,
  speechMs,
  voiceSound,
} from "../providers/voice/elevenlabs/secondfire-phone.test-support.js";

const FRAME_MS = 20;
const FRAME_BYTES = 160;
const SILENCE = Buffer.alloc(FRAME_BYTES, 0xff);
const VOICE = voiceSound(FRAME_MS);
export const STREAM = "MZ-line";

type Outgoing =
  | { event: "media"; media: { payload: string } }
  | { event: "mark"; mark: { name: string } }
  | { event: "clear" }
  | { event: "dtmf"; dtmf: { digits: string } };

/**
 * The phone network's end of a media socket, in real time: a frame every 20 ms, a playback queue
 * that `clear` empties, and marks echoed when the audio before them has played.
 */
export class PhoneLine extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  readonly keys: string[] = [];
  private readonly played: Buffer[] = [];
  /** When the line's speaker started and stopped making sound. */
  readonly sounds: { started: number; stopped?: number; cleared?: boolean }[] = [];
  private queue: ({ sound: Buffer } | { mark: string })[] = [];
  private talking = 0;
  private talked = deferred<number>();
  private readonly timer = setInterval(() => this.tick(), FRAME_MS);
  private ticks = 0;
  private readonly startedAt = performance.now();

  /** How this line confirms what it played. `early` is a network that echoes on arrival. */
  echoes: "played" | "never" | "early" | "other_stream" = "played";

  constructor(private readonly words: string[]) {
    super();
  }

  /** The words that came out of the speaker, cut where the sound was cut. */
  get heard() {
    return lettersIn(Buffer.concat(this.played));
  }

  get playing() {
    return this.sounds.at(-1)?.stopped === undefined && this.sounds.length > 0;
  }

  /** Says a phrase and resolves with the moment it ended. */
  async say(text: string, ms = speechMs(text)) {
    this.words.push(text);
    return this.noise(ms);
  }

  noise(ms: number) {
    this.talking = Math.ceil(ms / FRAME_MS);
    this.talked = deferred<number>();
    return this.talked.promise;
  }

  start(callSid: string, customParameters: Record<string, string>) {
    this.receive({ event: "start", start: { streamSid: STREAM, callSid, customParameters } });
  }

  /** The network reports the end of the stream, then closes the socket. */
  stop() {
    this.receive({ event: "stop" });
  }

  drop() {
    this.close(1006);
  }

  close(code?: number) {
    if (this.readyState !== this.OPEN) return;
    this.readyState = 3;
    clearInterval(this.timer);
    this.silence();
    this.emit("close", code);
  }

  send(raw: string) {
    const message = JSON.parse(raw) as Outgoing;
    if (message.event === "media") {
      const sound = Buffer.from(message.media.payload, "base64");
      // Frames that are due were played before this arrived.
      this.tick();
      if (!this.playing) this.sounds.push({ started: performance.now() });
      this.queue.push({ sound });
    } else if (message.event === "mark") {
      if (this.echoes === "early") this.confirm(message.mark.name);
      else this.queue.push({ mark: message.mark.name });
      this.echo();
    } else if (message.event === "dtmf") this.keys.push(message.dtmf.digits);
    else {
      if (this.playing) this.silence(true);
      const marks = this.queue.flatMap((item) => ("mark" in item ? [item.mark] : []));
      this.queue = [];
      for (const name of marks) this.confirm(name);
    }
  }

  private silence(cleared = false) {
    const sound = this.sounds.at(-1);
    if (sound && sound.stopped === undefined)
      Object.assign(sound, { stopped: performance.now(), cleared });
  }

  private echo() {
    for (let next = this.queue[0]; next && "mark" in next; next = this.queue[0]) {
      this.queue.shift();
      this.confirm(next.mark);
    }
  }

  private confirm(name: string) {
    if (this.echoes === "never") return;
    const streamSid = this.echoes === "other_stream" ? "MZ-other" : STREAM;
    this.receive({ event: "mark", streamSid, mark: { name } });
  }

  private receive(message: object) {
    this.emit("message", Buffer.from(JSON.stringify(message)));
  }

  /** Timers run late under load, so each tick sends every frame that is due. */
  private tick() {
    const due = Math.floor((performance.now() - this.startedAt) / FRAME_MS);
    for (; this.ticks < due && this.readyState === this.OPEN; this.ticks++) {
      const loud = this.talking > 0;
      this.receive({
        event: "media",
        media: { track: "inbound", payload: (loud ? VOICE : SILENCE).toString("base64") },
      });
      if (loud && --this.talking === 0) this.talked.resolve(performance.now());
      this.play();
    }
  }

  private play() {
    let left = FRAME_BYTES;
    while (left > 0) {
      const next = this.queue[0];
      if (!next || "mark" in next) break;
      const played = Math.min(left, next.sound.length);
      this.played.push(next.sound.subarray(0, played));
      next.sound = next.sound.subarray(played);
      left -= played;
      if (!next.sound.length) {
        this.queue.shift();
        this.echo();
      }
    }
    if (!this.queue.length) this.silence();
  }
}
