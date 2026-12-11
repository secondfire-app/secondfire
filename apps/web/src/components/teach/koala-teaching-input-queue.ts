import type { TeachGesture, TeachInputBatch } from "@rakazo/contracts";
import { TEACH_INPUT_BATCH_SIZE } from "@rakazo/contracts";
import { requestDeadline, withAbort } from "@rakazo/core";
import { enqueueTeachComputerInput, settleTeachComputerInput } from "./teach-computer-input-chain";

const BATCH_WINDOW_MS = 12;
type Batch = {
  gestures: TeachGesture[];
  flush: () => void;
  result: Promise<void>;
};
type Stream = {
  id: string;
  skillId: string;
  sequence: number;
  inFlight: number;
  pending?: Batch;
  closed?: boolean;
  cancelled?: boolean;
};
const streams = new Map<string, Stream>();

function coalesce(gestures: TeachGesture[], next: TeachGesture) {
  const last = gestures.at(-1);
  if (
    last?.kind === "pointer" &&
    next.kind === "pointer" &&
    last.type === "move" &&
    next.type === "move" &&
    last.button === next.button
  ) {
    gestures[gestures.length - 1] = next;
  } else if (
    last?.kind === "scroll" &&
    next.kind === "scroll" &&
    last.x === next.x &&
    last.y === next.y &&
    last.direction === next.direction &&
    last.amount + next.amount <= 20
  ) {
    gestures[gestures.length - 1] = { ...last, amount: last.amount + next.amount };
  } else {
    gestures.push(next);
  }
}

export function enqueueTeachGesture(
  botId: string,
  skillId: string,
  gesture: TeachGesture,
  send: (batch: TeachInputBatch) => Promise<unknown>,
  isCurrent?: () => boolean,
): Promise<void> {
  const stream = streamFor(botId, skillId);
  if (stream.closed) return Promise.resolve();
  if (gesture.kind === "clipboard") stream.pending?.flush();
  const pending = stream.pending;
  if (pending) {
    coalesce(pending.gestures, gesture);
    if (pending.gestures.length === TEACH_INPUT_BATCH_SIZE) pending.flush();
    return pending.result;
  }
  return queueBatch(stream, botId, skillId, gesture, send, isCurrent);
}

function streamFor(botId: string, skillId: string): Stream {
  const current = streams.get(botId);
  if (current?.skillId === skillId) return current;
  const stream = { id: crypto.randomUUID(), skillId, sequence: 0, inFlight: 0 };
  streams.set(botId, stream);
  return stream;
}

function queueBatch(
  stream: Stream,
  botId: string,
  skillId: string,
  gesture: TeachGesture,
  send: (batch: TeachInputBatch) => Promise<unknown>,
  isCurrent?: () => boolean,
) {
  const collect = stream.inFlight > 0 && gesture.kind !== "clipboard";
  let resolve!: () => void;
  const ready = new Promise<void>((complete) => {
    resolve = complete;
  });
  const gestures = [gesture];
  const queuedAt = performance.now();
  stream.inFlight++;
  const result = enqueueTeachComputerInput(botId, async () => {
    try {
      if (collect) await ready;
      if (stream.cancelled || (isCurrent && !isCurrent())) return;
      const deadline = requestDeadline(20_000, "Recording input did not finish in time.");
      try {
        await withAbort(
          send({
            skillId,
            streamId: stream.id,
            sequence: ++stream.sequence,
            queuedMs: Math.min(60_000, Math.round(performance.now() - queuedAt)),
            gestures,
          }),
          deadline.signal,
        );
      } finally {
        deadline.dispose();
      }
    } finally {
      stream.inFlight--;
    }
  });
  const flush = () => {
    clearTimeout(timer);
    stream.pending = undefined;
    resolve();
  };
  if (!collect) {
    resolve();
    return result;
  }
  const timer = setTimeout(flush, BATCH_WINDOW_MS);
  stream.pending = { gestures, flush, result };
  return result;
}

export async function stopTeachGestures(
  botId: string,
  skillId: string,
  stop: () => Promise<unknown>,
) {
  const stream = streamFor(botId, skillId);
  stream.closed = true;
  stream.pending?.flush();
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
