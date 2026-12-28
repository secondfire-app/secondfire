import type {
  LiveSound,
  LiveVoiceCallMessage,
  LiveVoiceClientMessage,
} from "@secondfire/contracts/voice-live";
import { getLogger, withoutLogContext } from "@secondfire/logging";
import { audioMs } from "../voice/pcm-duration.js";
import type { LiveVoiceFloor } from "./live-voice-floor.js";
import { callTurnKey } from "./secondfire-call-turns.js";

type Stage =
  | "voice_end"
  | "transcript"
  | "handoff"
  | "active"
  | "prepared"
  | "unavailable"
  | "requested"
  | "cancelled"
  | "ready"
  | "floor"
  | "admitted"
  | "access"
  | "delivery"
  | "audio"
  | "started"
  | "scheduled"
  | "drained";
type Turn = { key: string; origin: number; active: boolean; cancelled: boolean; sent: boolean };
type Device = { send(message: LiveVoiceCallMessage): void; cut(): void };
function mark(
  turn: Turn,
  stage: Stage,
  fields: Record<string, number | string | undefined> = {},
  at = performance.now(),
) {
  withoutLogContext(() =>
    getLogger().info("voice.live", {
      key: turn.key,
      stage,
      ms: Math.round(at - turn.origin),
      ...fields,
    }),
  );
}

export function floorReason(away: boolean, limits: Record<string, number>) {
  if (away) return "away";
  let reason = "free",
    until = Date.now();
  for (const [name, limit] of Object.entries(limits)) {
    if (limit > until) {
      reason = name;
      until = limit;
    }
  }
  return reason;
}

// Each clock measures only local intervals. The random message nonce joins
// device acknowledgements and run timing without logging a call or user id.
export class LivePace {
  private lastVoice?: number;
  private transcript?: number;
  private prepared?: { pcm?: string; at: number };
  private readonly turns = new Map<string, Turn>();
  private latest?: Turn;
  private next?: { turn: Turn; kind: LiveSound["kind"] };
  private playing?: Turn;
  private cueSentAt = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private receipts = new Map<string, { turn: Turn; started: boolean }>();
  private closed = false;
  constructor(
    private floor: LiveVoiceFloor,
    private device: Device,
  ) {}
  prepare(clip?: Promise<string | undefined>) {
    if (!clip) return;
    void clip
      .catch(() => undefined)
      .then((pcm) => {
        if (this.closed) return;
        this.prepared = { pcm, at: performance.now() };
        for (const turn of this.turns.values()) this.preparation(turn);
      });
  }
  private preparation(turn: Turn) {
    if (this.prepared)
      mark(turn, this.prepared.pcm ? "prepared" : "unavailable", {}, this.prepared.at);
  }
  voiced() {
    this.lastVoice = performance.now();
    this.cancel("caller");
  }
  heard() {
    this.transcript = performance.now();
  }
  begin(id: string, nonce: string) {
    this.cancel("next");
    const now = performance.now();
    const turn = {
      key: callTurnKey(nonce),
      origin: this.lastVoice ?? this.transcript ?? now,
      active: false,
      cancelled: false,
      sent: false,
    };
    this.latest = turn;
    this.turns.set(id, turn);
    if (this.lastVoice !== undefined) mark(turn, "voice_end", {}, this.lastVoice);
    if (this.transcript !== undefined) mark(turn, "transcript", {}, this.transcript);
    this.lastVoice = this.transcript = undefined;
    this.preparation(turn);
    mark(turn, "handoff");
  }
  active(id: string) {
    const turn = this.turns.get(id);
    if (turn) {
      turn.active = true;
      mark(turn, "active");
    }
  }
  get direct() {
    return !!this.prepared?.pcm;
  }
  get canPlay() {
    const t = this.latest;
    return !this.closed && !!t?.active && !t.cancelled && !t.sent;
  }
  play(line: string) {
    const turn = this.latest,
      pcm = this.prepared?.pcm;
    if (!turn || !pcm || !this.canPlay) return;
    turn.sent = true;
    this.playing = turn;
    this.cueSentAt = performance.now();
    // Older players have no drain event. Reserve just the PCM plus one player lead.
    this.reserve(pcm, 100);
    this.next = { turn, kind: "cue" };
    this.device.send({ type: "audio", payload: pcm, ...this.audio() });
    this.device.send({ type: "transcript", speaker: "bot", text: line, cue: true });
  }
  fallback() {
    const turn = this.latest;
    if (!turn) return;
    turn.sent = true;
    mark(turn, "requested");
    this.next = { turn, kind: "cue" };
  }
  private reserve(pcm: string, lead: number) {
    clearTimeout(this.timer);
    const timeout = Math.ceil(audioMs(pcm)) + lead;
    this.timer = setTimeout(() => this.release(), timeout);
    this.floor.cue(timeout);
  }
  private release() {
    clearTimeout(this.timer);
    if (this.playing) this.receipts.delete(`${this.playing.key}cue`);
    this.playing = undefined;
    this.floor.cue(0);
  }
  cancel(reason: "caller" | "ready" | "next" | "end" | "away") {
    const turn = this.latest;
    if (!turn || turn.cancelled) return;
    turn.cancelled = true;
    if (!turn.sent || this.playing) mark(turn, "cancelled", { reason });
    if (this.playing) {
      if (reason !== "end") this.device.cut();
      this.release();
    }
  }
  ready(id: string) {
    const turn = this.turns.get(id);
    if (turn) mark(turn, "ready", { reason: this.floor.reason() });
    this.cancel("ready");
    if (turn) mark(turn, "floor", { reason: this.floor.reason() });
  }
  admitted(id: string) {
    const turn = this.turns.get(id);
    if (turn) mark(turn, "admitted");
  }
  access(id: string) {
    const turn = this.turns.get(id);
    if (turn) mark(turn, "access");
  }
  delivered(id: string, spoken: boolean, final: boolean, answer: boolean) {
    const turn = this.turns.get(id);
    if (!turn) return;
    if (spoken) {
      const kind = answer ? "answer" : "update";
      mark(turn, "delivery", { kind });
      this.next = { turn, kind };
    }
    if (final) {
      if (this.latest === turn) this.cancel("ready");
      turn.active = false;
      this.turns.delete(id);
    }
  }
  audio(): { sound?: LiveSound } {
    if (!this.next) return {};
    const { turn, kind } = this.next;
    this.next = undefined;
    mark(turn, "audio", { kind });
    this.receipts.set(turn.key + kind, { turn, started: false });
    if (this.receipts.size > 16) this.receipts.delete(this.receipts.keys().next().value!);
    return { sound: { key: turn.key, kind } };
  }
  receipt(message: Extract<LiveVoiceClientMessage, { type: "sound" }>) {
    const { sound, event, delayMs, sinceVoiceMs } = message;
    if (
      typeof sound?.key !== "string" ||
      !["cue", "answer", "update"].includes(sound.kind) ||
      !["started", "scheduled", "drained"].includes(event) ||
      !valid(delayMs)
    )
      return;
    const token = sound.key + sound.kind;
    const receipt = this.receipts.get(token);
    if (!receipt || (receipt.started && event !== "drained")) return;
    const { turn } = receipt;
    if (event === "drained") {
      if (sound.kind !== "cue" || turn !== this.playing || !this.prepared?.pcm) return;
      // Some players omit start. Both clocks must allow at least half the clip.
      const elapsed = performance.now() - this.cueSentAt;
      if (Math.min(elapsed, delayMs) < audioMs(this.prepared.pcm) / 2) return;
    }
    this.receipts.delete(token);
    mark(turn, event, {
      kind: sound.kind,
      delayMs,
      sinceVoiceMs: valid(sinceVoiceMs) ? sinceVoiceMs : undefined,
    });
    if (event === "drained") this.release();
    else if (sound.kind === "cue" && turn === this.playing) {
      // Replace the estimate with a watchdog from the player's start. Drain
      // releases immediately. A dropped receipt cannot lock the floor.
      if (this.prepared?.pcm) this.reserve(this.prepared.pcm, 500);
      this.receipts.set(token, { turn, started: true });
    }
  }
  end() {
    this.closed = true;
    this.cancel("end");
    this.turns.clear();
    this.receipts.clear();
  }
}
function valid(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 3600000;
}
