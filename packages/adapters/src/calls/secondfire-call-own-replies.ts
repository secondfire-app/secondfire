import { isLoud } from "../voice/pcm-loudness.js";
import { mayTell, spokenWords } from "./secondfire-spoken-words.js";

/** Requests of one call that can still get an answer; the oldest of more than these is read whole. */
const MAX_REQUESTS = 100;

/** The numbers under which some sound was sent to the device. */
interface Sound {
  from: number;
  to: number;
}

/** What the model said of its own to one turn of the caller, before it handed the turn over. */
interface Reply {
  spoken: boolean;
  /** None for a device that gets no numbers, and so cannot say what it played. */
  sound?: Sound;
  /** The caller did not hear all of it. */
  lost: boolean;
  /** The turn was handed over, so what the model says now is no reply of its own to it. */
  over: boolean;
}

interface Request {
  reply: Reply;
  /** The model takes words for said that nobody heard, and they can be about this. */
  unsure: boolean;
  /** Such words about a later request, unless the answer to this one has any of them. */
  unheard: string[];
}

const silence = (): Reply => ({ spoken: false, lost: false, over: false });

/**
 * What the caller already heard from the model about each request, kept until its last result. A
 * result may be left out only if all of the model's own reply was played by the device and none of
 * its words since were kept from the caller. In doubt it is read in full: hearing something twice
 * is better than not at all.
 */
export class OwnReplies {
  private turn = silence();
  /** The caller was already noticed speaking, so the transcript to come is of these same words. */
  private announced = false;
  /** The reply whose line has not ended yet. */
  private speaking: Reply | undefined;
  private readonly requests = new Map<string, Request>();

  constructor(private readonly played: (sound: Sound) => boolean) {}

  /** The caller says something new. */
  callerSpeaks(): void {
    this.turn = silence();
    this.announced = true;
  }

  /** Words of the caller are transcribed, maybe only after the model began to answer them. */
  callerSaid(): void {
    if (!this.announced) this.callerSpeaks();
    this.announced = false;
  }

  /** The caller talks over the line that the model is in the middle of. */
  interrupted(): void {
    if (this.speaking) this.speaking.lost = true;
    this.speaking = undefined;
  }

  /** The line of the model ended. */
  lineEnded(): void {
    this.speaking = undefined;
  }

  /** This sound went on to the device. */
  sent(payload: string, seq?: number): void {
    const { turn } = this;
    if (turn.over) return;
    // The quiet after an earlier line is no reply.
    if (!turn.spoken && !isLoud(Buffer.from(payload, "base64"))) return;
    turn.spoken = true;
    if (seq !== undefined) turn.sound = { from: turn.sound?.from ?? seq, to: seq };
    this.speaking = turn;
  }

  /** The turn is handed over; says whether the model spoke to it first. */
  begin(id: string): boolean {
    const reply = this.turn;
    reply.over = true;
    this.requests.set(id, { reply, unsure: false, unheard: [] });
    const [oldest] = this.requests.keys();
    if (this.requests.size > MAX_REQUESTS) this.requests.delete(oldest!);
    return reply.spoken;
  }

  /** Speech of the model was thrown away; `text` if its words are known. */
  unheard(text?: string): void {
    this.turn.lost = true;
    const requests = [...this.requests.values()];
    const newest = requests.pop();
    if (newest) newest.unsure = true;
    for (const request of requests) {
      if (text) request.unheard.push(text);
      else request.unsure = true;
    }
  }

  /** Whether the caller may know this result already. */
  known(id: string, result: string): boolean {
    const request = this.requests.get(id);
    const sound = request?.reply.sound;
    if (!request || !sound || request.unsure || request.reply.lost) return false;
    const words = spokenWords(result);
    return !request.unheard.some((text) => mayTell(text, words)) && this.played(sound);
  }

  /** The last result of the request was given. */
  settled(id: string): void {
    this.requests.delete(id);
  }
}
