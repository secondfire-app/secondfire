import type {
  LiveVoiceClientMessage,
  LiveVoiceServerMessage,
} from "@secondfire/contracts/voice-live";
import { LIVE_VOICE_ALIVE_EVERY_MS } from "@secondfire/contracts/voice-live";
import { playedSound } from "@secondfire/core";
import type { WebSocket } from "ws";
import { audioMs } from "../voice/pcm-duration.js";

type Sound = Extract<LiveVoiceServerMessage, { type: "audio" }> & { seq?: number };

/** Silence with a mark by which the device's test can tell it apart. */
export function marked(ms: number, id: number): string {
  const sound = Buffer.alloc(ms * 48);
  if (ms) sound.writeUInt32LE(id);
  return sound.toString("base64");
}

/** Half a second of a voice. */
const LOUD = Buffer.from(
  Int16Array.from({ length: 12_000 }, (_, i) => 8_000 * Math.sin((2 * Math.PI * i) / 30)).buffer,
).toString("base64");

const mark = (payload: string) => {
  const sound = Buffer.from(payload, "base64");
  return sound.length ? sound.readUInt32LE() : 0;
};

/** The caller's device: its connection, its player and what it reports of it, as the apps do. */
export class TestDevice {
  /** What comes from the server is this late. */
  delayMs = 0;
  /** Sound after this many chunks is stuck on the way, with all that follows it. */
  takes = Number.POSITIVE_INFINITY;
  /** Its reports get lost. */
  silent = false;
  /** Chunks that arrived. */
  chunks = 0;
  received = 0;
  /** What it played to the end and could report, by the mark in the sound (`marked`). */
  readonly played = new Set<number>();
  private plays = new Set<ReturnType<typeof setTimeout>>();
  private coming = new Set<ReturnType<typeof setTimeout>>();
  private playsUntil = 0;
  private lastArrives = 0;
  private alive: ReturnType<typeof setInterval> | undefined;
  private readonly heard = playedSound((message) => {
    if (!this.silent) this.say(message);
  });

  constructor(
    private ws: WebSocket,
    /** An older app takes sound and says nothing of it. */
    private readonly reports = true,
  ) {
    this.listen(ws);
  }

  say(message: LiveVoiceClientMessage) {
    if (this.ws.readyState === this.ws.OPEN) this.ws.send(JSON.stringify(message));
  }

  /** The connection is gone; it goes on with what it has. */
  lose() {
    this.stop(this.coming);
    clearInterval(this.alive);
    this.ws.terminate();
  }

  /** Takes the call back on another connection, maybe with what the caller said meanwhile. */
  returns(ws: WebSocket, token: string, spoke = false) {
    this.listen(ws);
    this.say({ type: "return", token, received: this.received });
    if (spoke) this.say({ type: "audio", payload: LOUD, seq: 1 });
    this.say({ type: "alive", received: this.received });
  }

  hangUp() {
    if (this.reports) this.heard.cut();
    this.say({ type: "end" });
    this.close();
  }

  close() {
    clearInterval(this.alive);
    this.stop(this.coming);
    this.stop(this.plays);
  }

  private listen(ws: WebSocket) {
    this.ws = ws;
    ws.on("message", (raw) => {
      const message = JSON.parse(raw.toString()) as LiveVoiceServerMessage;
      const now = Date.now();
      // Nothing overtakes what was sent before it.
      this.lastArrives = Math.max(this.lastArrives, now + this.delayMs);
      if (this.lastArrives === now && !this.coming.size) return this.take(message);
      const arrives = setTimeout(() => {
        this.coming.delete(arrives);
        this.take(message);
      }, this.lastArrives - now);
      this.coming.add(arrives);
    });
    ws.on("close", () => clearInterval(this.alive));
    this.alive = setInterval(
      () => this.say({ type: "alive", received: this.received }),
      LIVE_VOICE_ALIVE_EVERY_MS,
    );
  }

  private take(message: LiveVoiceServerMessage) {
    if (this.chunks >= this.takes) return;
    if ("seq" in message && message.seq) this.received = message.seq;
    if (message.type === "audio") this.play(message);
    if (message.type === "returned" && this.reports) this.heard.again();
    if (message.type !== "speech_started") return;
    if (this.reports) this.heard.cut();
    this.stop(this.plays);
    this.playsUntil = 0;
  }

  private play({ payload, seq }: Sound) {
    this.chunks += 1;
    if (this.reports) this.heard.queued(seq);
    this.playsUntil = Math.max(Date.now(), this.playsUntil) + audioMs(payload);
    const ends = setTimeout(() => {
      this.plays.delete(ends);
      if (!this.reports) return;
      this.played.add(mark(payload));
      this.heard.played(seq);
    }, this.playsUntil - Date.now());
    this.plays.add(ends);
  }

  private stop(timers: Set<ReturnType<typeof setTimeout>>) {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  }
}
