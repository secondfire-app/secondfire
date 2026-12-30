import { randomUUID } from "node:crypto";
import type { PhoneMediaEvent, RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import { retry } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging";

const BYTES_PER_MS = 8;
/** Two clocks and one network frame may disagree by this much about when the sound was over. */
const EARLY_MS = 100;
/** A line that has not confirmed this long after the sound was over never will. */
const LATE_MS = 3_000;
const SAVE = { attempts: 3, delayMs: 100, retryable: () => true };

type Sound = NonNullable<Extract<RealtimeVoiceEvent, { type: "introduction" }>["sound"]>;

export type PhoneLine = {
  streamId: string;
  /** Asks the line to say when everything sent so far has been played. */
  mark: (id: string) => void;
  /** Keeps with the call whether whoever listens now has heard the notice. */
  save: (told: boolean) => Promise<unknown>;
  /** The call may not move to another server before this is over. */
  wait: (saved: Promise<unknown>) => void;
  /** Says the introduction from its start. */
  again: () => void;
  /** They have heard it, and that is on record. */
  told: (itemId: string) => void;
};

/**
 * Whether the person listening now has heard the whole introduction. That is true only once the
 * provider has declared its sound complete, all of that sound went to the line, and the line has
 * confirmed this very mark on this very stream, no sooner than the sound can have been played.
 * With any of it missing the introduction is said again.
 */
export class PhoneNotice {
  /** From the moment an introduction is due until it was heard. */
  saying: boolean;
  private sent = new Map<string | undefined, number>();
  private playingUntil = 0;
  /** The sound the line has yet to confirm, until that is on record. */
  private pending?: { mark: string; itemId: string; over: number; heard?: boolean };
  private late?: ReturnType<typeof setTimeout>;
  private finished = false;
  private saving: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly line: PhoneLine,
    due: boolean,
  ) {
    this.saying = due;
  }

  /** Sound that went to the line. */
  sound(payload: string, itemId: string | undefined) {
    const bytes = Buffer.byteLength(payload, "base64");
    if (this.saying) this.sent.set(itemId, (this.sent.get(itemId) ?? 0) + bytes);
    this.playingUntil = Math.max(performance.now(), this.playingUntil) + bytes / BYTES_PER_MS;
  }

  /** What the line still held was thrown away. */
  cleared() {
    this.sent.clear();
    this.playingUntil = 0;
    this.drop();
  }

  begins() {
    this.saying = true;
    this.restart();
  }

  /** Whoever listened is leaving. It is due once somebody else speaks. */
  left() {
    this.saying = false;
    this.restart();
  }

  private restart() {
    this.sent.clear();
    this.drop();
    this.line.wait(
      bestEffort(
        "record that somebody else may be listening",
        retry(() => this.save(false), SAVE),
      ),
    );
  }

  /** One after another, so that the last one holds. */
  private save(told: boolean) {
    const save = () => this.line.save(told);
    const saved = this.saving.then(save, save);
    this.saving = saved;
    return saved;
  }

  /** The provider has handed over everything it will say. */
  complete({ itemId, bytes }: Sound) {
    if (!bytes || this.sent.get(itemId) !== bytes) return this.line.again();
    const pending = { mark: randomUUID(), itemId, over: this.playingUntil };
    this.pending = pending;
    this.line.mark(pending.mark);
    this.late = setTimeout(
      () => {
        this.drop();
        this.line.again();
      },
      pending.over - performance.now() + LATE_MS,
    );
  }

  /** True when the event was about the introduction. */
  played({ id, streamId }: Extract<PhoneMediaEvent, { type: "playback" }>) {
    const { pending } = this;
    if (!pending || pending.mark !== id) return false;
    // Too early or from another stream proves nothing. The real one can still come.
    if (streamId !== this.line.streamId || performance.now() < pending.over - EARLY_MS) return true;
    if (!pending.heard) void this.confirm(pending);
    return true;
  }

  private async confirm(pending: NonNullable<PhoneNotice["pending"]>) {
    pending.heard = true;
    clearTimeout(this.late);
    const save = retry(() => this.save(true), SAVE);
    const saved = await bestEffort(
      "record that a phone notice was heard",
      save.then(() => true),
    );
    if (this.finished) return;
    // It began again meanwhile, so what was confirmed no longer counts.
    if (this.pending !== pending)
      return void (await bestEffort("take back a phone notice", this.forget()));
    this.drop();
    if (!saved) return this.line.again();
    this.saying = false;
    this.line.told(pending.itemId);
  }

  /** Someone else may be listening from here on. Nothing may happen before this is on record. */
  forget() {
    return this.save(false);
  }

  private drop() {
    clearTimeout(this.late);
    this.pending = undefined;
  }

  finish() {
    this.finished = true;
    this.drop();
  }
}
