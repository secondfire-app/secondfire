import type { RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import type { Actor } from "@secondfire/contracts";
import { callClientNonce } from "@secondfire/core";
import type { CallListener, PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  appendEventInTransaction,
  atCallPlaces,
  callPlaceFields,
  createThreadMessageInTransaction,
  markHeardInCall,
  readToFirstUnknown,
  runAsTenant,
} from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { CallHeard } from "./secondfire-call-heard.js";
import { CallStarts } from "./secondfire-call-starts.js";

type Speaker = "user" | "bot";
type Place = Promise<number | undefined>;
interface Line {
  speaker: Speaker;
  text: string;
  place: Place;
  /** Its place is its own, not only the likeliest one. */
  sure: boolean;
}

/** Lines that are written together, and the places of the call's words that are not written yet. */
interface Taken {
  lines: Line[];
  others: Place[];
}

interface SpokenRow {
  text: string;
  place?: number;
}

interface CallChat {
  prisma: PrismaClient;
  events: Pick<ThreadEvents, "notify" | "publishSpaceChange">;
  actor: Actor;
  callId: string;
  threadId: string;
  bot: { id: string };
}

const plain = (text: string) => text.replace(/\s+/g, " ").trim();

/** The next position of the chat, kept empty until the words that took it are written. */
async function reserve({ prisma, actor, threadId }: CallChat): Promise<number> {
  const { nextMessageSeq } = await runAsTenant(actor, () =>
    prisma.thread.update({
      where: { id: threadId },
      data: { nextMessageSeq: { increment: 1 } },
      select: { nextMessageSeq: true },
    }),
  );
  return nextMessageSeq - 1;
}

/**
 * Keeps a live call's chat in the order it was spoken. The call writes words only once it knows
 * who answers them, while anyone else (the bot's run, the same person typing) writes at any time.
 * So each line has one place, taken as it begins (`CallStarts`) and never moved, and is written
 * straight there. A place that is never used stays empty.
 */
export class CallOrder {
  private readonly starts = new CallStarts<Place>(() => this.next());
  /** Transcribed, and not written yet. */
  private lines: Line[] = [];
  private last: Promise<unknown> = Promise.resolve();
  private readonly listener: CallListener;
  readonly heard = new CallHeard(() =>
    bestEffort(
      "live-voice.mark-heard",
      runAsTenant(this.chat.actor, async () => {
        this.tellRead(await markHeardInCall(this.chat.prisma, this.listener));
      }),
    ),
  );

  constructor(private readonly chat: CallChat) {
    const { threadId, callId, actor } = chat;
    this.listener = { threadId, callId, userId: actor.userId, heard: this.heard.messages };
  }

  /** Sees every event before the call does; `judge` says what of it goes on to the call. */
  accept(event: RealtimeVoiceEvent, judge: () => RealtimeVoiceEvent[]): RealtimeVoiceEvent[] {
    if (this.starts.repeats(event)) return [];
    if (event.type === "audio") this.heard.made(event);
    if (event.type === "audio_done") this.heard.complete(event.itemId);
    const passed = judge();
    // A line that is thrown away leaves its place empty.
    if (event.type === "transcript" && !passed.some(({ type }) => type === "transcript"))
      this.starts.ends(event);
    if (event.type === "closed") {
      this.starts.reset();
      this.heard.reset();
    }
    return passed;
  }

  /** Follows what goes on to the call. Sound that is held back has not been heard yet. */
  follow(event: RealtimeVoiceEvent): void {
    if (event.type === "speech_started") this.starts.callerStarts(event.itemId);
    if (event.type === "party_speaking") this.starts.callerSays();
    if (event.type === "audio") {
      this.starts.voiceSounds(event.itemId);
      this.heard.sound(event);
    }
    if (event.type !== "transcript") return;
    const line = this.starts.ends(event);
    const speaker = event.speaker === "party" ? "user" : "bot";
    if (speaker === "bot") this.heard.says(event.text, event.itemId);
    // What reads out an answer is already in the chat.
    if (speaker === "user" || !event.relayed)
      this.lines.push({ speaker, text: event.text.trim(), ...line });
  }

  /** Words of the caller are recognized; `caption`: all of the line so far. */
  words(caption: string): void {
    this.starts.callerSays(caption);
  }

  /** The lines that these words are made of, which are written now. */
  take(speaker: Speaker, text: string): Taken {
    const words = plain(text);
    const own = this.lines.filter((line) => line.speaker === speaker);
    for (let first = 0; first < own.length; first += 1) {
      let joined = "";
      for (let last = first; last < own.length && joined.length < words.length; last += 1) {
        joined = plain(`${joined} ${own[last]!.text}`);
        if (joined !== words) continue;
        const lines = own.slice(first, last + 1);
        this.lines = this.lines.filter((line) => !lines.includes(line));
        return { lines, others: [...this.lines.map(({ place }) => place), ...this.starts.open] };
      }
    }
    return { lines: [], others: [] };
  }

  /** Adds words of the call to the chat, each line at its place. */
  async write(speaker: Speaker, text: string, taken: Taken): Promise<void> {
    const { prisma, events, actor, callId, threadId, bot } = this.chat;
    const botId = bot.id;
    for (const row of await this.rows(text, taken)) {
      const clientNonce = callClientNonce(callId);
      const blocks = [{ kind: "text" as const, text: row.text }];
      const { seq, read } = await atCallPlaces(this.listener, [{ ...row, clientNonce }], () =>
        prisma.$transaction(async (tx) => {
          const message = await createThreadMessageInTransaction(tx, {
            threadId,
            role: speaker,
            botId: speaker === "bot" ? botId : undefined,
            authorUserId: speaker === "user" ? actor.userId : undefined,
            blocks,
            clientNonce,
          });
          const event = await appendEventInTransaction(tx, {
            spaceId: actor.spaceId,
            threadId,
            botId,
            type: "thread.message.created",
            payload: { messageId: message.id, role: speaker, blocks, ...callPlaceFields(message) },
          });
          return { seq: event.seq, read: await readToFirstUnknown(tx, this.listener) };
        }),
      );
      await events.notify(threadId, seq);
      this.tellRead(read);
    }
  }

  /**
   * For words handed to the bot: has the send write them where they were said, in the one
   * transaction that also makes their run. `send` gets the words of the first row.
   */
  sending(words: string, clientNonce: string) {
    const taken = this.take("user", words);
    return async <T>(send: (text: string) => Promise<T>): Promise<T> => {
      const rows = (await this.rows(words, taken)).map((row, i) => ({
        ...row,
        clientNonce: i ? callClientNonce(this.chat.callId, { live: true }) : clientNonce,
      }));
      return atCallPlaces(this.listener, rows, () => send(rows[0]!.text));
    };
  }

  /**
   * Lines said in a row share one row of the chat, unless something has its place in between. In
   * doubt they do not: a row too many hides nothing, and two sentences made one do.
   */
  private async rows(text: string, { lines, others }: Taken): Promise<SpokenRow[]> {
    if (!lines.length) return [{ text }];
    const known = await Promise.all(
      lines.map(async ({ text, place, sure }) => ({ text, place: await place, sure })),
    );
    const last = Number.POSITIVE_INFINITY;
    const places = (await Promise.all(others)).flatMap((place) => place ?? []);
    const between = [...(await this.saved(known)), ...places];
    const rows: (SpokenRow & { end: number; sure: boolean })[] = [];
    for (const line of known.sort((a, b) => (a.place ?? last) - (b.place ?? last))) {
      const { place = last } = line;
      const row = rows.at(-1);
      const apart = between.some((seq) => row && seq > row.end && seq < place);
      if (row?.sure && line.sure && place < last && !apart) {
        row.text += ` ${line.text}`;
        row.end = place;
      } else rows.push({ ...line, end: place });
    }
    return rows.map(({ text, place }) => ({ text, place }));
  }

  /** The places of the messages among these lines. */
  private async saved(lines: SpokenRow[]): Promise<number[]> {
    const places = lines.flatMap(({ place }) => place ?? []);
    if (places.length < 2) return [];
    const { prisma, actor, threadId } = this.chat;
    const messages = await runAsTenant(actor, () =>
      prisma.message.findMany({
        where: { threadId, seq: { gt: Math.min(...places), lt: Math.max(...places) } },
        select: { seq: true },
      }),
    );
    return messages.map(({ seq }) => seq);
  }

  /** Lists of chats show which are unread. */
  private tellRead(read: boolean): void {
    const { events, actor } = this.chat;
    const told = read && events.publishSpaceChange?.(actor.spaceId, "runs");
    if (told) void bestEffort("live-voice.tell-read", told);
  }

  /** Places are taken one after another, in the order things were heard. */
  private next(): Place {
    const place = this.last.then(() => bestEffort("live-voice.reserve-place", reserve(this.chat)));
    this.last = place;
    return place;
  }
}
