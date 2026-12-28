import type { RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import { reads, spokenWords } from "../../../calls/secondfire-spoken-words.js";

/** The end event of a reply can be missing. Its sound is over after this long without any. */
const READ_QUIET_MS = 1_500;
/** An interruption without words, such as a cough: the report is read again after this. */
const RETRY_MS = 2_000;
/** The sound or the words of a report may only be slow to come. */
const SLOW_MS = 5_000;
/** Steady noise around the caller must not keep the report back forever. */
const RETRY_MAX_WAIT_MS = 15_000;

interface Report {
  text: string;
  /** What the bot wrote is worth repeating; a line for this very moment is not. */
  keep: boolean;
  heard: boolean;
  interrupted: boolean;
  repeated: boolean;
  /** The words the agent says it spoke, which can arrive before, during or after their sound. */
  said: string;
}

/**
 * Lets only the reading of a report out of an ElevenLabs agent, which also answers the caller on
 * its own. A report opens the sound, the end of its reading closes it, and one that nobody could
 * hear is read again.
 */
export class ReportReader {
  private report: Report | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private interruptedAt = -1;
  /** The newest event of a reply nobody hears. What is left of it can arrive during a report. */
  private mutedUpTo = -1;
  private callerLoudAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly emit: (event: RealtimeVoiceEvent) => void,
    /** Hands the agent a report; false when the connection is gone. */
    private readonly send: (text: string) => boolean,
  ) {}

  read(text: string, keep: boolean): void {
    const unheard = this.report?.keep && !this.report.heard ? this.report.text : undefined;
    if (unheard && !keep) return;
    this.finish();
    this.start(unheard ? `${unheard}\n${text}` : text, keep);
  }

  callerLoud(): void {
    this.callerLoudAt = Date.now();
  }

  audio(payload: string, eventId?: number): void {
    const { report } = this;
    if (!report) {
      this.mutedUpTo = Math.max(this.mutedUpTo, eventId ?? -1);
      return;
    }
    if (eventId !== undefined && (eventId < this.interruptedAt || eventId <= this.mutedUpTo))
      return;
    report.heard = true;
    report.interrupted = false;
    this.finishWhenQuiet(report);
    this.emit({ type: "audio", payload });
  }

  words(text: string): void {
    const { report } = this;
    if (!report || !text.trim()) return;
    // Before any sound, they can still belong to the muted reply the report took the place of.
    if (!report.heard && this.mutedUpTo >= 0 && !reads(text, spokenWords(report.text))) return;
    report.said = text;
    if (report.heard) this.finishWhenQuiet(report);
  }

  complete(eventId?: number): void {
    if (!this.report?.heard || (eventId !== undefined && eventId <= this.mutedUpTo)) return;
    this.finish();
  }

  interruption(eventId = -1): void {
    this.interruptedAt = Math.max(this.interruptedAt, eventId);
    // A report cuts off the agent's own reply, which nobody heard. That is not the caller.
    if (!this.report || this.report.heard) this.emit({ type: "speech_started" });
    if (!this.report) return;
    this.report.interrupted = true;
    this.retryLater(Date.now());
  }

  /** The caller's words are in. Their question does not cost them the report before it. */
  callerSpoke(): void {
    const { report } = this;
    if (!report) return;
    if (!report.heard && report.keep) this.start(report.text, true);
    // They cut it off on purpose.
    else if (!report.heard || report.interrupted) this.finish();
  }

  /** Reports the words of the reading under way. */
  finish(): void {
    const { report } = this;
    clearTimeout(this.timer);
    this.report = undefined;
    if (report?.heard && report.said)
      this.emit({ type: "transcript", speaker: "agent", text: report.said, relayed: true });
  }

  private start(text: string, keep: boolean, repeated = false): void {
    clearTimeout(this.timer);
    this.report = this.send(text)
      ? { text, keep, repeated, heard: false, interrupted: false, said: "" }
      : undefined;
    if (this.report) this.retryLater(Date.now());
  }

  private finishWhenQuiet({ said }: Report): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.finish(), said ? READ_QUIET_MS : SLOW_MS);
  }

  private retryLater(since: number): void {
    clearTimeout(this.timer);
    const wait = this.report?.heard ? RETRY_MS : SLOW_MS;
    this.timer = setTimeout(() => {
      const { report } = this;
      if (!report) return;
      const talking = Date.now() - this.callerLoudAt < READ_QUIET_MS;
      if (talking && Date.now() - since < RETRY_MAX_WAIT_MS) this.retryLater(since);
      else if (report.keep && !report.repeated) this.start(report.text, true, true);
      else this.finish();
    }, wait);
  }
}
