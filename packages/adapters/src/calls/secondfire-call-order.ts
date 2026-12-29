import type { RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import type { Actor } from "@secondfire/contracts";
import { callClientNonce } from "@secondfire/core";
import type { PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  appendEventInTransaction,
  atCallPlace,
  callPlaceFields,
  createThreadMessageInTransaction,
  runAsTenant,
} from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";

type Speaker = "user" | "bot";
type Place = Promise<number | undefined>;

interface CallChat {
  prisma: PrismaClient;
  events: Pick<ThreadEvents, "notify">;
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
 * So each line takes its place as it is first heard, and is written straight there. A place that
 * is never used stays empty.
 */
export class CallOrder {
  /** The place of what the caller is saying; `words`: they were recognized, so not just noise. */
  private user: { place: Place; words: boolean } | undefined;
  /** The place of what the voice is heard saying; `cut`: the caller talked over it. */
  private bot: { place: Place; cut: boolean } | undefined;
  private heardLines: { speaker: Speaker; text: string; place: Place }[] = [];
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly chat: CallChat,
    private readonly takePlace: () => Promise<number> = () => reserve(chat),
  ) {}

  /**
   * Sees every event of the voice and what of it goes on to the call. Sound held back takes no
   * place until it is let through, so sound that is thrown away never has one.
   */
  follow(event: RealtimeVoiceEvent, passed: RealtimeVoiceEvent[] = [event]): void {
    const { type } = event;
    if (type === "speech_started") {
      if (this.bot) this.bot.cut = true;
      // Speech that never gave a word was noise; this is a new start.
      if (!this.user?.words) this.user = undefined;
      this.user ??= { place: this.next(), words: false };
    }
    if (type === "party_speaking") this.words();
    if (passed.some((other) => other.type === "audio")) {
      if (this.bot?.cut) this.bot = undefined;
      this.bot ??= { place: this.next(), cut: false };
    }
    if (type === "transcript" && event.speaker === "agent") {
      if (!passed.some((other) => other.type === "transcript")) this.bot = undefined;
    }
  }

  /** Words of the caller are recognized, even if only the start of them. */
  words(): void {
    this.user ??= { place: this.next(), words: false };
    this.user.words = true;
  }

  /** A line as transcribed. `relayed`: it reads out an answer that is already in the chat. */
  heard(speaker: Speaker, text: string, relayed?: boolean): void {
    if (relayed && speaker === "bot") {
      this.bot = undefined;
      return;
    }
    if (speaker === "user") this.words();
    const place = (speaker === "user" ? this.user : this.bot)?.place ?? this.next();
    this[speaker] = undefined;
    this.heardLines.push({ speaker, text: plain(text), place });
  }

  /** The answer goes to the voice: speech with no words by now was noise. */
  quiet(): void {
    if (!this.user?.words) this.user = undefined;
  }

  /** The place of the words now written, which may join several lines: that of the first. */
  take(speaker: Speaker, text: string): Place | undefined {
    const words = plain(text);
    const own = this.heardLines.filter((line) => line.speaker === speaker);
    for (let first = 0; first < own.length; first += 1) {
      let joined = "";
      for (let last = first; last < own.length && joined.length < words.length; last += 1) {
        joined = plain(`${joined} ${own[last]!.text}`);
        if (joined !== words) continue;
        const written = own.slice(first, last + 1);
        this.heardLines = this.heardLines.filter((line) => !written.includes(line));
        return written[0]!.place;
      }
    }
    return undefined;
  }

  /** Adds a line of the call to the chat, at its place if it took one. */
  async write(speaker: Speaker, text: string, taken: Place | undefined): Promise<void> {
    const { prisma, events, actor, callId, threadId, bot } = this.chat;
    const botId = bot.id;
    const place = await taken;
    const clientNonce = callClientNonce(callId);
    const blocks = [{ kind: "text" as const, text }];
    const committed = await atCallPlace(place, clientNonce, () =>
      prisma.$transaction(async (tx) => {
        const message = await createThreadMessageInTransaction(tx, {
          threadId,
          role: speaker,
          botId: speaker === "bot" ? botId : undefined,
          authorUserId: speaker === "user" ? actor.userId : undefined,
          blocks,
          clientNonce,
        });
        return appendEventInTransaction(tx, {
          spaceId: actor.spaceId,
          threadId,
          botId,
          type: "thread.message.created",
          payload: { messageId: message.id, role: speaker, blocks, ...callPlaceFields(message) },
        });
      }),
    );
    await events.notify(threadId, committed.seq);
  }

  /**
   * For words handed to the bot: has the send write them where they were said, in the one
   * transaction that also makes their run.
   */
  sending(words: string, clientNonce: string) {
    const taken = this.take("user", words);
    return async <T>(send: () => Promise<T>): Promise<T> =>
      atCallPlace(await taken, clientNonce, send);
  }

  /** Places are taken one after another, in the order things were heard. */
  private next(): Place {
    const place = this.last.then(() => bestEffort("live-voice.reserve-place", this.takePlace()));
    this.last = place;
    return place;
  }
}
