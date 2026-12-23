import { randomUUID } from "node:crypto";
import type { RealtimeVoiceEvent } from "@rakazo/adapter-kit";
import { getLogger, withoutLogContext } from "@rakazo/logging";
import type { LiveVoiceNews } from "./live-voice-news.js";

/** Audio cannot be checked against a transcript that may arrive later. Drop it while the
 * bot checks, before it reaches the device, chat, or renewed model's history. */
export class CallAnswer {
  private readonly key = randomUUID();
  private readonly started = performance.now();
  private readonly pending = new Map<string, number>();
  private delegated = false;
  private reading = false;

  begin(id: string) {
    this.delegated = true;
    this.reading = false;
    this.pending.set(id, performance.now());
  }

  get waiting() {
    return this.pending.size > 0 && !this.reading;
  }

  accept(event: RealtimeVoiceEvent): RealtimeVoiceEvent | undefined {
    if (event.type === "speech_started" || event.type === "party_speaking") this.reading = false;
    if (event.type === "audio" && this.waiting) return;
    if (event.type !== "transcript") return event;
    if (event.speaker === "agent" && this.waiting) return;
    // A tool-based model does not mark report transcripts. The bot already wrote the result.
    const relay = event.speaker === "agent" && this.reading && event.relayed === undefined;
    if (event.speaker === "agent") this.reading = false;
    return relay ? { ...event, relayed: true } : event;
  }

  delivered(id: string, spoken: boolean, outcome?: LiveVoiceNews["kind"]) {
    const start = this.pending.get(id);
    if (start === undefined && !outcome) return;
    if (spoken) this.reading = true;
    this.pending.delete(id);
    this.report(outcome ?? (spoken ? "reply" : "joined"), start ?? this.started);
  }

  end(error: boolean) {
    this.report(error ? "error" : this.pending.size ? "pending" : "ended", this.started);
  }

  private report(outcome: string, start: number) {
    withoutLogContext(() =>
      getLogger().info("voice.call", {
        key: this.key,
        mode: "live",
        delegated: this.delegated,
        outcome,
        elapsedMs: Math.round(performance.now() - start),
      }),
    );
  }
}
