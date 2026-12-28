import type { PilotStop } from "@secondfire/contracts";
import { newClientId } from "../primitives/client-id.js";
import { isRetryableError } from "../primitives/retry-policy.js";

type Chat = { botId?: string; groupId?: string; sideThreadId?: string };

/** The Stops of each chat whose answer never arrived, by the id they were sent with. */
const lost = new Map<string, Set<string>>();

export const stopChatKey = ({ botId, groupId, sideThreadId }: Chat) =>
  [groupId ?? botId, sideThreadId].join("\n");

function keep(chat: Chat, stopId: string) {
  const key = stopChatKey(chat);
  lost.set(key, (lost.get(key) ?? new Set()).add(stopId));
}

/** The worst answer of several, with whether any action had already started. */
function together(outcomes: Array<PilotStop | null | undefined>): PilotStop | undefined {
  const found = outcomes.filter((outcome) => outcome != null);
  if (!found.length) return undefined;
  const state = (["unconfirmed", "stopped", "nothing"] as const).find((worst) =>
    found.some((outcome) => outcome.state === worst),
  );
  return {
    state: state ?? "nothing",
    commandStarted: found.some(({ commandStarted }) => commandStarted),
  };
}

/** Sends one Stop under an id of its own, kept while nobody knows whether it arrived. */
export async function sendStop<T>(chat: Chat, send: (stopId: string) => Promise<T>): Promise<T> {
  const stopId = newClientId();
  try {
    return await send(stopId);
  } catch (error) {
    if (isRetryableError(error)) keep(chat, stopId);
    throw error;
  }
}

/**
 * How this chat's lost Stops ended, together with `outcome`. `find` asks the server about one
 * and stops nothing; one that fails is asked again next time.
 */
export async function withLostStops(
  chat: Chat,
  find: (stopId: string) => Promise<PilotStop | null>,
  outcome?: PilotStop,
): Promise<PilotStop | undefined> {
  const key = stopChatKey(chat);
  const stopIds = [...(lost.get(key) ?? [])];
  // Taken first, so two readers never tell the person twice.
  lost.delete(key);
  const found = await Promise.all(
    stopIds.map((stopId) =>
      find(stopId).catch((error: unknown) => {
        // A refusal is final: this person can no longer see the chat, or it is gone.
        if (isRetryableError(error)) keep(chat, stopId);
        return null;
      }),
    ),
  );
  return together([outcome, ...found]);
}
