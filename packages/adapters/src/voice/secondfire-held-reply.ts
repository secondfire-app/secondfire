import type { RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import { newClientId } from "@secondfire/core";

/** The tool that hands the caller's question to the bot. */
const HANDS_OVER = "ask_bot";
/** Base64 of about four minutes, far more than a spoken reply. */
const HELD_CHARS_MAX = 16_000_000;

/**
 * Holds back each reply of a realtime model until it is complete. Only then does the service say
 * whether the reply also asks the bot, and what the model said ahead of that is a guess.
 * A reply too long to hold is dropped, since nobody can tell whether it is one.
 */
export class HeldReply {
  private events: RealtimeVoiceEvent[] = [];
  private heldChars = 0;
  private active = false;
  private grace?: ReturnType<typeof setTimeout>;
  private requestId?: string;
  private responseStarted = false;
  private speculative = false;
  private retryResult = false;
  private release?: ReturnType<typeof setTimeout>;
  /** Something new to say came in during a reply. The service takes one reply at a time. */
  private replyWanted = false;

  constructor(
    private readonly emit: (event: RealtimeVoiceEvent) => void,
    private readonly createReply: () => void,
  ) {}

  /** The hold for a session that can ask the bot. Phone lines and screen control have none. */
  static for(
    session: Record<string, unknown>,
    ...rest: ConstructorParameters<typeof HeldReply>
  ): HeldReply | undefined {
    const tools = Array.isArray(session.tools) ? session.tools : [];
    return tools.some((tool) => tool?.name === HANDS_OVER) ? new HeldReply(...rest) : undefined;
  }

  // Phone audio streams directly. Serialize only response requests, including
  // the interval before the provider acknowledges the waiting line.
  static forCallbacks(session: Record<string, unknown>, send: (id: string) => void) {
    if (
      !Array.isArray(session.tools) ||
      !session.tools.some((tool) => tool?.name === "confirm_time")
    )
      return;
    const queue: HeldReply = new HeldReply(
      () => {},
      () => {
        queue.active = true;
        clearTimeout(queue.release);
        queue.release = setTimeout(() => queue.finished("cancelled", []), 5000);
        queue.responseStarted = false;
        queue.requestId = newClientId();
        send(queue.requestId);
      },
    );
    return queue;
  }

  private acknowledged() {
    clearTimeout(this.grace);
    this.grace = undefined;
    this.requestId = undefined;
    this.speculative = false;
  }

  started(): void {
    // An unsolicited response can start before our busy rejection arrives.
    clearTimeout(this.grace);
    this.grace = undefined;
    this.responseStarted = true;
    if (!this.replyWanted) this.retryResult = false;
    clearTimeout(this.release);
    this.active = true;
    this.clear();
  }

  add(event: RealtimeVoiceEvent): void {
    if (event.type === "audio") this.heldChars += event.payload.length;
    if (this.heldChars > HELD_CHARS_MAX) this.events = [];
    else this.events.push(event);
  }

  /** The caller speaks: the service drops this reply and makes a new one after their words. */
  callerSpeaks(): void {
    this.acknowledged();
    clearTimeout(this.release);
    this.active = false;
    this.replyWanted = false;
    this.clear();
  }

  // A busy rejection identifies a competing response even after response.created.
  rejected(id?: string, alreadyActive = false) {
    const pending = this.requestId;
    if (!pending || (id && id !== pending)) return;
    if (alreadyActive) {
      // The original request may already be speaking when its speculative retry loses.
      if (!this.speculative) this.refused();
      this.acknowledged();
      return;
    }
    if (this.responseStarted) return;
    // Untagged errors may concern another message. Give response.created priority.
    if (!id) {
      if (this.retryResult && !this.replyWanted)
        this.grace ??= setTimeout(() => {
          if (this.replyWanted) return;
          this.acknowledged();
          this.speculative = true;
          this.retryResult = false;
          this.createReply();
        }, 600);
      return;
    }
    this.acknowledged();
    if (this.retryResult && !this.replyWanted) {
      this.retryResult = false;
      this.createReply();
      return;
    }
    this.finished("cancelled", []);
  }
  /** Asks for a reply now, or after the one under way. */
  request(result = false): void {
    this.retryResult = result;
    if (this.active) this.replyWanted = true;
    else this.createReply();
  }

  /** The service refused a reply because it had just begun one by itself. */
  refused(): void {
    this.active = true;
    this.replyWanted = true;
  }

  finished(status: string | undefined, output: { name?: string }[]): void {
    const { events, replyWanted } = this;
    if (!replyWanted) this.retryResult = false;
    const guess = output.some(({ name }) => name === HANDS_OVER);
    this.callerSpeaks();
    // A reply begun before the news it was waiting for is already out of date.
    if (!guess && !replyWanted && status !== "cancelled") events.forEach(this.emit);
    if (replyWanted) this.createReply();
  }

  private clear(): void {
    this.events = [];
    this.heldChars = 0;
  }
}

// Some services accept a tool response directly, without a response.create.
// Cover generation latency too. Release the result if the provider goes silent.
export class SpokenTurn {
  private timer?: ReturnType<typeof setTimeout>;
  private speaking = false;
  close() {
    clearTimeout(this.timer);
    this.pending = undefined;
  }
  private pending?: () => void;
  start() {
    if (this.speaking) return;
    this.speaking = true;
    this.timer = setTimeout(() => this.finish(), 5000);
  }
  finish() {
    clearTimeout(this.timer);
    this.speaking = false;
    const pending = this.pending;
    this.pending = undefined;
    pending?.();
  }
  deliver(name: string, send: () => void) {
    if (name === "confirm_time" && this.speaking) this.pending = send;
    else send();
  }
}
