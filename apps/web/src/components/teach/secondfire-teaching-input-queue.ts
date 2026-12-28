import type { TeachGesture, TeachInputBatch } from "@secondfire/contracts";
import { TEACH_INPUT_BATCH_SIZE } from "@secondfire/contracts";
import { requestDeadline, withAbort } from "@secondfire/core";
import { enqueueTeachComputerInput, settleTeachComputerInput } from "./teach-computer-input-chain";

const BATCH_WINDOW_MS = 12;
const MAX_WAITING_BATCHES = 4;
type SendBatch = (batch: TeachInputBatch, signal: AbortSignal) => Promise<unknown>;
type Batch = {
  gestures: TeachGesture[];
  ready: () => void;
  result: Promise<void>;
};
type Stream = {
  id: string;
  skillId: string;
  sequence: number;
  waiting: number;
  sending: boolean;
  pressed?: boolean;
  tail?: Batch;
  closed?: boolean;
  cancelled?: boolean;
};
const streams = new Map<string, Stream>();

export class TeachInputQueueFullError extends Error {
  constructor() {
    super("Recording input queue is full.");
  }
}

function mergeAdjacent(gestures: TeachGesture[], next: TeachGesture): boolean {
  const last = gestures.at(-1);
  if (
    last?.kind === "pointer" &&
    next.kind === "pointer" &&
    last.type === "move" &&
    next.type === "move" &&
    last.button === next.button
  ) {
    gestures[gestures.length - 1] = next;
    return true;
  }
  if (
    last?.kind === "scroll" &&
    next.kind === "scroll" &&
    last.x === next.x &&
    last.y === next.y &&
    last.direction === next.direction &&
    last.amount + next.amount <= 20
  ) {
    gestures[gestures.length - 1] = { ...last, amount: last.amount + next.amount };
    return true;
  }
  return false;
}

export function enqueueTeachGesture(
  botId: string,
  skillId: string,
  gesture: TeachGesture,
  send: SendBatch,
  isCurrent?: () => boolean,
): Promise<void> {
  const stream = streamFor(botId, skillId);
  if (stream.closed) return Promise.resolve();
  const down = gesture.kind === "pointer" && gesture.type === "down";
  const up = gesture.kind === "pointer" && gesture.type === "up";
  if (up && !stream.pressed) return Promise.resolve();

  const tail = stream.tail;
  if (tail && gesture.kind !== "clipboard") {
    if (mergeAdjacent(tail.gestures, gesture)) return tail.result;
    if (tail.gestures.length < TEACH_INPUT_BATCH_SIZE && stream.waiting <= MAX_WAITING_BATCHES) {
      tail.gestures.push(gesture);
      if (down || up) stream.pressed = down;
      if (tail.gestures.length === TEACH_INPUT_BATCH_SIZE) tail.ready();
      return tail.result;
    }
  }

  // Leave one slot for releasing a button whose press was already accepted.
  if (stream.waiting >= MAX_WAITING_BATCHES && !up) {
    return Promise.reject(new TeachInputQueueFullError());
  }
  if (down || up) stream.pressed = down;
  tail?.ready();
  stream.tail = undefined;
  return queueBatch(stream, botId, gesture, send, isCurrent);
}

function streamFor(botId: string, skillId: string): Stream {
  const current = streams.get(botId);
  if (current?.skillId === skillId) return current;
  const stream = { id: crypto.randomUUID(), skillId, sequence: 0, waiting: 0, sending: false };
  streams.set(botId, stream);
  return stream;
}

function queueBatch(
  stream: Stream,
  botId: string,
  gesture: TeachGesture,
  send: SendBatch,
  isCurrent?: () => boolean,
) {
  const collect = (stream.sending || stream.waiting > 0) && gesture.kind !== "clipboard";
  let release!: () => void;
  const ready = new Promise<void>((complete) => {
    release = complete;
  });
  const queuedAt = performance.now();
  const gestures = [gesture];
  const timer = collect ? setTimeout(release, BATCH_WINDOW_MS) : undefined;
  stream.waiting++;
  const result = enqueueTeachComputerInput(botId, async () => {
    if (collect) await ready;
    stream.waiting--;
    // The timer only makes a batch eligible. It stays mutable until dispatch begins.
    if (stream.tail?.gestures === gestures) stream.tail = undefined;
    if (stream.cancelled || (isCurrent && !isCurrent())) return;
    stream.sending = true;
    const deadline = requestDeadline(20_000, "Recording input did not finish in time.");
    try {
      await withAbort(
        send(
          {
            skillId: stream.skillId,
            streamId: stream.id,
            sequence: ++stream.sequence,
            queuedMs: Math.min(60_000, Math.round(performance.now() - queuedAt)),
            gestures,
          },
          deadline.signal,
        ),
        deadline.signal,
      );
    } catch (error) {
      // Only unsent gestures enter the new stream. The failed batch may have reached the desktop.
      stream.id = crypto.randomUUID();
      stream.sequence = 0;
      throw error;
    } finally {
      deadline.dispose();
      stream.sending = false;
    }
  });
  if (collect) {
    stream.tail = {
      gestures,
      result,
      ready: () => {
        clearTimeout(timer);
        release();
      },
    };
  }
  return result;
}

export async function stopTeachGestures(
  botId: string,
  skillId: string,
  stop: () => Promise<unknown>,
) {
  const stream = streamFor(botId, skillId);
  stream.closed = true;
  stream.tail?.ready();
  try {
    await settleTeachComputerInput(botId);
    stream.cancelled = true;
    await stop();
  } catch (error) {
    stream.closed = false;
    stream.cancelled = false;
    throw error;
  }
}
