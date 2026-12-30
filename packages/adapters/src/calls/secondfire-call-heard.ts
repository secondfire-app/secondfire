import type { RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import type { LiveVoiceClientMessage } from "@secondfire/contracts/voice-live";
import { audioMs } from "../voice/pcm-duration.js";
import type { LiveVoiceNews } from "./live-voice-news.js";
import { spokenWords } from "./secondfire-spoken-words.js";

type Sound = Extract<RealtimeVoiceEvent, { type: "audio" }>;
type Played = Extract<LiveVoiceClientMessage, { type: "played" }>;

/** Nobody speaks faster, so less sound than this was not all of the words. */
const WORD_MIN_MS = 60;
/** So few words can be in any sentence. They count only as a line of their own. */
const FEW_WORDS = 2;
/** A device reports a new stretch after each interruption; the older ones are long settled. */
const MAX_STRETCHES = 50;

/** An answer the voice was given to read. */
interface Answer {
  messageId: string;
  words: string[];
  /** A line of the voice began since. */
  begun: boolean;
}

/** From the first to the last number that sound was sent to the device under. */
interface Stretch {
  from: number;
  to: number;
}

/** One line of the voice, under the name the service gives to both its sound and its words. */
interface Line {
  answer: Answer;
  /** Chunks of sound the service made that did not go on to the device, or not yet. */
  kept: number;
  soundMs: number;
  /** None for a device that gets no numbers, and so cannot say what it played. */
  sent?: Stretch;
  /** The service said that this was all of its sound. */
  complete: boolean;
  words?: string[];
}

const all = (words: string[]) => ` ${words.join(" ")} `;

/** Whether this line said the whole answer, and all of its sound was sent to the device. */
function proves({ answer, kept, soundMs, complete, words }: Line): boolean {
  if (!complete || kept || !words || soundMs < answer.words.length * WORD_MIN_MS) return false;
  return answer.words.length <= FEW_WORDS
    ? all(words) === all(answer.words)
    : all(words).includes(all(answer.words));
}

/**
 * Which messages of the bot the caller heard. The one proof is a line of the voice that has the
 * answer in its words, and the device's own word that it played all of that line's sound. Sound
 * and words belong together only by the name the service gives them, so a service that names no
 * lines proves nothing, and neither does a device that only received the sound or says nothing.
 * How much time went by proves nothing either.
 */
export class CallHeard {
  readonly messages = new Set<string>();
  private given: Answer | undefined;
  /** By the service's name for them; no line for one that can prove nothing any more. */
  private readonly lines = new Map<string, Line | undefined>();
  /** Lines that said an answer, until the device has played them. */
  private said: { messageId: string; sent: Stretch }[] = [];
  /** What the device played, by its first number. */
  private readonly playedFrom = new Map<number, number>();
  /** Sound that never reached the device, which cannot know that. */
  private readonly unsent = new Set<number>();
  private lastSent = 0;
  private saving: Promise<unknown> = Promise.resolve();

  constructor(
    /** Saves that more of `messages` were heard. */
    private readonly save: () => Promise<unknown>,
  ) {}

  /** The voice got this news to say. */
  give(news: LiveVoiceNews): void {
    const messageId = "messageId" in news ? news.messageId : undefined;
    const words = "text" in news ? spokenWords(news.text) : [];
    this.given = messageId && words.length ? { messageId, words, begun: false } : undefined;
  }

  /** The service made this sound. It can be held back, or never go on to the device. */
  made({ itemId }: Sound): void {
    const { given } = this;
    if (given) given.begun = true;
    if (!itemId) return;
    if (!this.lines.has(itemId))
      this.lines.set(itemId, given && { answer: given, kept: 0, soundMs: 0, complete: false });
    const line = this.lines.get(itemId);
    if (line) line.kept += 1;
  }

  /** This sound was sent to the device under this number. */
  sent({ itemId, payload }: Sound, seq?: number): void {
    if (seq !== undefined) this.lastSent = seq;
    this.change(itemId, (line) => {
      line.kept -= 1;
      line.soundMs += audioMs(payload);
      line.sent = seq === undefined ? undefined : { from: line.sent?.from ?? seq, to: seq };
    });
  }

  /** The service made all of the line's sound. */
  complete(itemId: string): void {
    this.change(itemId, (line) => {
      line.complete = true;
    });
  }

  /** The line is transcribed. */
  says(text: string, itemId?: string): void {
    this.change(itemId, (line) => {
      line.words = spokenWords(text);
    });
  }

  /** What the device played, as an untrusted client gives it. */
  played({ from, to }: Pick<Played, "from" | "to">): void {
    const real = Number.isSafeInteger(from) && Number.isSafeInteger(to);
    if (!real || from < 1 || from > to || to > this.lastSent) return;
    this.playedFrom.delete(from);
    this.playedFrom.set(from, to);
    const [oldest] = this.playedFrom.keys();
    if (this.playedFrom.size > MAX_STRETCHES) this.playedFrom.delete(oldest!);
    this.settle();
  }

  /** Whether the device played this sound from its first piece to its last. */
  playedWhole(sound: Stretch): boolean {
    return (
      [...this.playedFrom].some(([from, to]) => from <= sound.from && sound.to <= to) &&
      ![...this.unsent].some((seq) => sound.from <= seq && seq <= sound.to)
    );
  }

  /** This sound never gets to the device. */
  missed(seq?: number): void {
    if (seq !== undefined) this.unsent.add(seq);
  }

  /** The device stops what it plays, as when the caller speaks. */
  cut(): void {
    this.forget();
  }

  /** The session broke off. Another one names its lines afresh. */
  reset(): void {
    this.forget();
    this.lines.clear();
  }

  /** The call is over, and what was heard is saved. */
  async end(): Promise<void> {
    await this.saving;
  }

  private change(itemId: string | undefined, by: (line: Line) => void): void {
    const line = itemId ? this.lines.get(itemId) : undefined;
    if (!itemId || !line) return;
    by(line);
    if (!proves(line)) return;
    this.lines.set(itemId, undefined);
    if (this.given === line.answer) this.given = undefined;
    if (!line.sent) return;
    this.said.push({ messageId: line.answer.messageId, sent: line.sent });
    this.settle();
  }

  /** An answer whose reading broke off is not known from what comes later. */
  private forget(): void {
    if (this.given?.begun) this.given = undefined;
  }

  /** Takes the answers whose sound the device played from its first piece to its last. */
  private settle(): void {
    const heard = this.said.filter(({ sent }) => this.playedWhole(sent));
    if (!heard.length) return;
    this.said = this.said.filter((line) => !heard.includes(line));
    for (const { messageId } of heard) this.messages.add(messageId);
    this.saving = this.saving.then(this.save);
  }
}
