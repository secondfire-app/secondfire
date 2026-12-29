import type { RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import { UNENDED_SPEECH_MS } from "./live-voice-floor.js";
import { continuesLine, spokenWords } from "./secondfire-spoken-words.js";

type Transcript = Extract<RealtimeVoiceEvent, { type: "transcript" }>;

/** So many words in common are no coincidence. */
const SURE_WORDS = 3;

const goesFurther = (words: string[], before: string[]) =>
  words.length > before.length || words.at(-1)!.length > before.at(-1)!.length;

interface Start<Place> {
  place: Place;
  /** The voice service's name for this line, where it has one. */
  id?: string;
  /** The caller: the words recognized so far. */
  said: string[];
  /** The caller: something was recognized, so it is not just a noise. */
  words: boolean;
  /** The voice: the caller talked over it. */
  cut: boolean;
  at: number;
}

/**
 * Where each line of a call began. A line takes its place once, at the first sign of it: for the
 * caller the start of their speech or the first recognized word, for the voice the first sound let
 * through. A new line begins when its speaker has none open, or when what arrives does not go on
 * with the open one. So a line whose transcript never comes leaves its place empty.
 */
export class CallStarts<Place> {
  private caller: Start<Place>[] = [];
  private voice: Start<Place>[] = [];
  /** The transcripts that came, by the service's name for the line. */
  private readonly ended = new Map<string, string>();

  constructor(
    private readonly next: () => Place,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** The places of what is being said now. */
  get open(): Place[] {
    return [...this.caller, ...this.voice].map(({ place }) => place);
  }

  callerStarts(id?: string): void {
    for (const line of this.voice) line.cut = true;
    if (id && (this.ended.has(id) || this.caller.some((line) => line.id === id))) return;
    // A start that gave no word before the next one was a noise.
    if (!id) this.caller = this.caller.filter((line) => line.id || line.words);
    this.caller.push(this.begin(id));
  }

  /** Words are recognized; `caption`: the line so far. */
  callerSays(caption?: string): void {
    const said = spokenWords(caption ?? "");
    const last = this.caller.at(-1);
    if (last?.id) {
      last.words = true;
      return;
    }
    // After another start, the line before it goes on only with more words, or with enough of them.
    const known = this.caller.findLast(
      (line) =>
        continuesLine(said, line.said) &&
        (line === last || line.said.length >= SURE_WORDS || goesFurther(said, line.said)),
    );
    if (known) {
      // They only paused: the start in between was of the same line.
      this.caller = this.caller.slice(0, this.caller.indexOf(known) + 1);
      known.said = said;
      return;
    }
    const goesOn = last?.words ? !said.length || !last.said.length : this.awaitsWords(last);
    const line = goesOn && last ? last : this.begin();
    if (line !== last) this.caller.push(line);
    line.words = true;
    if (said.length) line.said = said;
  }

  /** Speech with no word for this long was a noise. */
  private awaitsWords(line: Start<Place> | undefined): boolean {
    return !!line && this.now() - line.at < UNENDED_SPEECH_MS;
  }

  voiceSounds(id?: string): void {
    const open = this.voice.findLast((line) => !line.cut && (!id || !line.id || line.id === id));
    if (open) return;
    this.voice = this.voice.filter((line) => line.id);
    this.voice.push(this.begin(id));
  }

  /** The same transcript of the caller once more, not the same words said again. */
  repeats(event: RealtimeVoiceEvent): boolean {
    if (event.type !== "transcript" || event.speaker !== "party" || !event.itemId) return false;
    return this.ended.get(event.itemId) === event.text;
  }

  /** The line is transcribed: gives its place. */
  ends({ speaker, text, itemId }: Transcript): Place {
    return (speaker === "party" ? this.callerEnds(text, itemId) : this.voiceEnds(itemId)).place;
  }

  /** The session broke off: what was being said gets no transcript any more. */
  reset(): void {
    this.caller = [];
    this.voice = [];
  }

  private callerEnds(text: string, id?: string): Start<Place> {
    const own = id ? this.caller.find((line) => line.id === id) : undefined;
    if (id) this.ended.set(id, text);
    if (own) {
      this.caller = this.caller.filter((line) => line !== own);
      return own;
    }
    const nameless = this.caller.filter((line) => !line.id);
    const said = spokenWords(text);
    const last = nameless.at(-1);
    // A start with no words came after it: a noise, or a new line. A few words can begin both.
    const known = nameless.findLast(
      ({ said: before }) =>
        continuesLine(said, before) &&
        (said.length === before.length || before.length >= SURE_WORDS),
    );
    // A final transcript can differ from the words first recognized; then it is the newest line.
    const line = known ?? (last?.words || this.awaitsWords(last) ? last : undefined);
    const passed = line ? nameless.slice(0, nameless.indexOf(line) + 1) : nameless;
    this.caller = this.caller.filter((one) => !passed.includes(one));
    return line ?? this.begin();
  }

  private voiceEnds(id?: string): Start<Place> {
    const own = id ? this.voice.findLast((line) => line.id === id) : undefined;
    if (own) {
      this.voice = this.voice.filter((line) => line !== own);
      return own;
    }
    const nameless = id ? this.voice.filter((line) => !line.id) : this.voice;
    const line = nameless.find(({ cut }) => !cut) ?? nameless.at(-1) ?? this.begin();
    this.voice = this.voice.filter((one) => !nameless.includes(one));
    return line;
  }

  private begin(id?: string): Start<Place> {
    return { place: this.next(), id, said: [], words: false, cut: false, at: this.now() };
  }
}
