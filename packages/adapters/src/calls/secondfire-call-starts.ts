import type { RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import { UNENDED_SPEECH_MS } from "./live-voice-floor.js";
import { spokenWords } from "./secondfire-spoken-words.js";

type Transcript = Extract<RealtimeVoiceEvent, { type: "transcript" }>;

/** Where a line goes. `sure`: the place is its own, by the service's name for it or its words. */
interface LinePlace<Place> {
  place: Place;
  sure: boolean;
}

/** So many words at the start of a line are enough to know it again. */
const KNOWN_WORDS = 3;

interface Start<Place> {
  place: Place;
  /** The voice service's name for this line, where it has one. */
  id?: string;
  /** The caller: the words recognized so far. */
  said: string[];
  /** The caller: something was recognized, so it is not just a noise. */
  spoke: boolean;
  /** The caller: a later line was transcribed before this one. */
  passed: boolean;
  /** The voice: the caller talked over it. */
  cut: boolean;
  at: number;
}

const letters = (words: string[]) => words.join("");
const same = (one: string[], other: string[]) => letters(one) === letters(other);
/** A service adds words to a line as it hears them; the last one may still be cut short. */
const grows = (from: string[], to: string[]) => letters(to).startsWith(letters(from));

/**
 * Where each line of a call began. A line takes its place once, at the first sign of it: for the
 * caller the start of their speech or the first recognized word, for the voice the first sound let
 * through. A transcript takes the start with its id. Without one it takes the start whose words it
 * begins with, or else the newest, and is `sure` only of one with exactly its words. The starts of
 * other lines stay open for as long as they can be known again.
 */
export class CallStarts<Place> {
  private caller: Start<Place>[] = [];
  private voice: Start<Place>[] = [];
  /** The transcripts of this session, by speaker and the service's name for the line. */
  private readonly transcribed = new Map<string, string[]>();

  constructor(
    private readonly next: () => Place,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** The places of what is being said now. */
  get open(): Place[] {
    const caller = this.caller.filter((line) => line.id || line.spoke);
    return [...caller, ...this.voice].map(({ place }) => place);
  }

  callerStarts(id?: string): void {
    for (const line of this.voice) line.cut = true;
    if (id && (this.transcribed.has(`party ${id}`) || this.caller.some((line) => line.id === id)))
      return;
    this.dropNoise();
    this.caller.push(this.begin(id));
  }

  /** Words are recognized; `caption`: the line so far. */
  callerSays(caption = ""): void {
    const said = spokenWords(caption);
    const current = this.caller.filter((line) => !line.passed);
    const last = current.at(-1);
    if (last && (last.id || (last.spoke && (!said.length || grows(last.said, said))))) {
      last.spoke = true;
      if (said.length) last.said = said;
      return;
    }
    const before = last?.spoke ? undefined : current.findLast((line) => line.spoke);
    let line = last && !last.spoke && this.recent(last) ? last : undefined;
    // The same line with more words, or enough of them: the start in between was only a pause.
    if (
      before?.said.length &&
      grows(before.said, said) &&
      (said.length >= KNOWN_WORDS || !same(before.said, said))
    )
      line = before;
    if (line !== last) this.dropNoise();
    if (!line) {
      line = this.begin();
      this.caller.push(line);
    }
    line.spoke = true;
    line.said = said;
  }

  voiceSounds(id?: string): void {
    const open = this.voice.findLast((line) => !line.cut && (!id || !line.id || line.id === id));
    if (open) return;
    this.voice = this.voice.filter((line) => line.id);
    this.voice.push(this.begin(id));
  }

  /** The service reports a transcript once more, which is not the same words said again. */
  repeats(event: RealtimeVoiceEvent): boolean {
    if (event.type !== "transcript" || !event.itemId) return false;
    const name = `${event.speaker} ${event.itemId}`;
    const texts = this.transcribed.get(name) ?? [];
    if (texts.includes(event.text)) return true;
    this.transcribed.set(name, [...texts, event.text]);
    return false;
  }

  /** The line is transcribed. */
  ends({ speaker, text, itemId }: Transcript): LinePlace<Place> {
    return speaker === "party"
      ? this.callerEnds(spokenWords(text), itemId)
      : this.voiceEnds(itemId);
  }

  /** The session broke off. Another one names its lines afresh and does not transcribe these. */
  reset(): void {
    this.caller = [];
    this.voice = [];
    this.transcribed.clear();
  }

  private callerEnds(said: string[], id?: string): LinePlace<Place> {
    const line = id ? this.caller.find((start) => start.id === id) : this.likeliest(said);
    if (!line) return { place: this.next(), sure: false };
    const twins = this.caller.filter((start) => !start.id && same(start.said, said));
    const at = this.caller.indexOf(line);
    this.caller = this.caller.filter((start, i) => {
      if (start.id || i > at) return start !== line;
      start.passed = true;
      return i < at && start.said.length > 0;
    });
    const sure = !!id || (said.length > 0 && twins.length === 1 && twins[0] === line);
    return { place: line.place, sure };
  }

  private likeliest(said: string[]): Start<Place> | undefined {
    const nameless = this.caller.filter((line) => !line.id);
    const begun = nameless
      .filter((line) => line.said.length && grows(line.said, said))
      .sort((a, b) => letters(a.said).length - letters(b.said).length);
    return (
      begun.findLast((line) => line.said.length >= KNOWN_WORDS || same(line.said, said)) ??
      nameless.findLast((line) => !line.passed && (line.spoke || this.recent(line))) ??
      begun.at(-1)
    );
  }

  private voiceEnds(id?: string): LinePlace<Place> {
    const own = id ? this.voice.findLast((line) => line.id === id) : undefined;
    if (own) {
      this.voice = this.voice.filter((line) => line !== own);
      return { place: own.place, sure: true };
    }
    const nameless = id ? this.voice.filter((line) => !line.id) : this.voice;
    const line = nameless.find(({ cut }) => !cut) ?? nameless.at(-1);
    this.voice = this.voice.filter((one) => !nameless.includes(one));
    return { place: line ? line.place : this.next(), sure: false };
  }

  /** A start with neither a name nor a word before the next sign of speech was a noise. */
  private dropNoise(): void {
    this.caller = this.caller.filter((line) => line.id || line.spoke);
  }

  private recent(line: Start<Place>): boolean {
    return this.now() - line.at < UNENDED_SPEECH_MS;
  }

  private begin(id?: string): Start<Place> {
    const line = { id, said: [], spoke: false, passed: false, cut: false };
    return { place: this.next(), ...line, at: this.now() };
  }
}
