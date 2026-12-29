import type { RealtimeVoiceEvent } from "@secondfire/adapter-kit";
import type { Actor } from "@secondfire/contracts";
import { callClientNonce } from "@secondfire/core";
import type { Prisma, PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  appendEventInTransaction,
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

/** A client that shows a chat live can hold at most this many messages written since the words. */
const LATER_MESSAGES = 20;

const plain = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * Keeps a live call's chat in the order it was spoken. The call writes words only once it knows
 * who answers them, and the bot's answer is written by its run at any time. While the bot works,
 * each line takes its place in the chat as its first sound arrives, and keeps it until written.
 * A place that is never used stays empty.
 */
export class CallOrder {
  /** Places taken for lines that are being spoken. */
  private speaking: Partial<Record<Speaker, Place>> = {};
  private heardLines: { speaker: Speaker; text: string; place: Place | undefined }[] = [];

  constructor(
    private readonly chat: CallChat,
    /** Runs a task after the chat writes already under way, so places follow them. */
    private readonly queue: (task: () => Place) => Place,
    /** Whether an answer of the bot can be written at any moment. */
    private readonly underWay: () => boolean,
  ) {}

  /**
   * Sees every event of the voice as it arrives, also sound that is held back for now, and what of
   * it goes on to the call. A line that is dropped gives up its place.
   */
  follow(event: RealtimeVoiceEvent, passed: RealtimeVoiceEvent[] = [event]): void {
    const { type } = event;
    if (type === "audio") this.started("bot");
    if (type === "speech_started" || type === "party_speaking") this.started("user");
    if (type === "transcript" && event.speaker === "agent" && !passed.includes(event)) {
      if (!passed.some((other) => other.type === "transcript")) delete this.speaking.bot;
    }
  }

  /** A line as transcribed. `relayed`: it reads out an answer that is already in the chat. */
  heard(speaker: Speaker, text: string, relayed?: boolean): void {
    if (relayed && speaker === "bot") {
      delete this.speaking.bot;
      return;
    }
    this.started(speaker);
    const place = this.speaking[speaker];
    delete this.speaking[speaker];
    this.heardLines.push({ speaker, text: plain(text), place });
  }

  /** The caller is quiet and the answer goes to the voice: a sound with no words was noise. */
  quiet(): void {
    this.speaking = {};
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
        return written.find((line) => line.place)?.place;
      }
    }
    return undefined;
  }

  /** Adds a line of the call to the chat, at its place if it took one. */
  async write(speaker: Speaker, text: string, taken: Place | undefined): Promise<void> {
    const { prisma, events, actor, callId, threadId, bot } = this.chat;
    const botId = bot.id;
    const place = await taken;
    const blocks = [{ kind: "text" as const, text }];
    const committed = await prisma.$transaction(async (tx) => {
      const message = await createThreadMessageInTransaction(tx, {
        threadId,
        role: speaker,
        botId: speaker === "bot" ? botId : undefined,
        authorUserId: speaker === "user" ? actor.userId : undefined,
        blocks,
        clientNonce: callClientNonce(callId),
      });
      const placeBefore = await this.moveBack(tx, message.id, place);
      return appendEventInTransaction(tx, {
        spaceId: actor.spaceId,
        threadId,
        botId,
        type: "thread.message.created",
        payload: { messageId: message.id, role: speaker, blocks, callId, ...placeBefore },
      });
    });
    await events.notify(threadId, committed.seq);
  }

  /**
   * For words handed to the bot: the send writes them as any request, then this puts them where
   * they were said, if something was written in between.
   */
  sending(words: string) {
    const taken = this.take("user", words);
    return async <T extends { messageId: string }>(sent: T): Promise<T> => {
      const place = await taken;
      if (place !== undefined) {
        await bestEffort("live-voice.place-words", this.place(sent.messageId, words, place));
      }
      return sent;
    };
  }

  private async place(messageId: string, text: string, place: number): Promise<void> {
    const { prisma, events, actor, callId, threadId, bot } = this.chat;
    const committed = await runAsTenant(actor, () =>
      prisma.$transaction(async (tx) => {
        // Holds the chat still while looking at what came after.
        await tx.thread.update({
          where: { id: threadId },
          data: { nextMessageSeq: { increment: 0 } },
        });
        const placeBefore = await this.moveBack(tx, messageId, place);
        if (!placeBefore) return undefined;
        const blocks = [{ kind: "text" as const, text }];
        return appendEventInTransaction(tx, {
          spaceId: actor.spaceId,
          threadId,
          botId: bot.id,
          type: "thread.message.updated",
          payload: { messageId, role: "user", blocks, callId, ...placeBefore },
        });
      }),
    );
    if (committed) await events.notify(threadId, committed.seq);
  }

  /** Moves a message just written to `place` and names the messages it now comes before. */
  private async moveBack(
    tx: Prisma.TransactionClient,
    messageId: string,
    place: number | undefined,
  ): Promise<{ placeBefore: string[] } | undefined> {
    if (place === undefined) return undefined;
    const later = await tx.message.findMany({
      where: { threadId: this.chat.threadId, seq: { gt: place }, id: { not: messageId } },
      orderBy: { seq: "asc" },
      take: LATER_MESSAGES,
      select: { id: true },
    });
    // Even with nothing after it yet: a later line can have an earlier place than this write.
    await tx.message.update({ where: { id: messageId }, data: { seq: place } });
    return later.length ? { placeBefore: later.map(({ id }) => id) } : undefined;
  }

  private started(speaker: Speaker): void {
    if (!this.underWay()) return;
    this.speaking[speaker] ??= this.queue(() =>
      bestEffort("live-voice.reserve-place", this.reserve()),
    );
  }

  private async reserve(): Promise<number> {
    const { prisma, actor, threadId } = this.chat;
    const { nextMessageSeq } = await runAsTenant(actor, () =>
      prisma.thread.update({
        where: { id: threadId },
        data: { nextMessageSeq: { increment: 1 } },
        select: { nextMessageSeq: true },
      }),
    );
    return nextMessageSeq - 1;
  }
}
