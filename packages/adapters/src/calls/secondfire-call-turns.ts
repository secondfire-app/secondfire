import type { CallTurnInput } from "@rakazo/contracts";
import { getLogger, withoutLogContext } from "@rakazo/logging";

/** Longer than any turn a caller waits for. */
const KEEP_MS = 30 * 60_000;
const KEEP_MAX = 2_000;

export type CallTurn = CallTurnInput & { receivedAt: number };

/**
 * What the app said about the turns of calls under way, only in this process's memory: a turn that
 * moves to another process loses its measure, not its answer.
 */
const turns = new Map<string, CallTurn>();
const keyOf = (userId: string, ref: string) => `${userId}:${ref}`;

/** `ref` is the message's nonce, or the run whose question the caller answers. */
export function noteCallTurn(
  userId: string,
  ref: string | undefined,
  turn: CallTurnInput | undefined,
): void {
  if (!ref || !turn) return;
  const now = Date.now();
  for (const [key, { receivedAt }] of turns) {
    if (turns.size < KEEP_MAX && now - receivedAt < KEEP_MS) break;
    turns.delete(key);
  }
  const key = keyOf(userId, ref);
  turns.delete(key);
  turns.set(key, { ...turn, receivedAt: now });
}

export function callTurnOf(
  run: { id: string; userId: string },
  clientNonce: string | null | undefined,
): CallTurn | undefined {
  return (
    turns.get(keyOf(run.userId, run.id)) ??
    (clientNonce ? turns.get(keyOf(run.userId, clientNonce)) : undefined)
  );
}

/** The turn, given up: work that goes on later, as after an approval, is not measured from it. */
export function takeCallTurn(...of: Parameters<typeof callTurnOf>): CallTurn | undefined {
  const turn = callTurnOf(...of);
  const [{ id, userId }, clientNonce] = of;
  turns.delete(keyOf(userId, id));
  if (clientNonce) turns.delete(keyOf(userId, clientNonce));
  return turn;
}

/**
 * How long the server took for one turn, from its arrival. The app reports its own times under the
 * same random key; neither names the call, the chat or the person.
 */
export function logCallTurn(
  turn: CallTurn | undefined,
  run: {
    startedAt: number;
    /** Offsets from the start, as response timing collects them. */
    fields: Record<string, number>;
    /** When the answer could first be said. */
    answeredAt?: number;
    endedAt: number;
  },
): void {
  if (!turn) return;
  const after = (at: number | undefined) =>
    at === undefined ? undefined : Math.max(0, at - turn.receivedAt);
  const stage = (name: string) => {
    const offset = run.fields[`run.${name}_ms`];
    return offset === undefined ? undefined : after(run.startedAt + offset);
  };
  withoutLogContext(() =>
    getLogger().info("voice.turn", {
      key: turn.key,
      startMs: after(run.startedAt),
      modelRequestMs: stage("model_request"),
      firstTextMs: stage("first_text"),
      answerMs: after(run.answeredAt),
      endMs: after(run.endedAt),
      modelCalls: run.fields["run.model_calls"],
    }),
  );
}
