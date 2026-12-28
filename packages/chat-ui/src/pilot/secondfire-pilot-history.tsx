import type { LiveThreadSnapshot } from "@secondfire/core";
import { activeThreadRuns, pilotRunEnds } from "@secondfire/core";
import type { ComponentType, ReactNode } from "react";
import { useMemo } from "react";

type Chat = { botId?: string; groupId?: string; sideThreadId?: string };
type Rows = ReadonlyMap<string, ReactNode[]>;

/** Adds the history of each finished Pilot work to what a chat shows under its messages. */
export function usePilotHistoryRows<T extends Rows | undefined>(
  PilotHistory: ComponentType<{ chat: Chat; runId: string }>,
  { botId, groupId, sideThreadId }: Chat,
  snapshot: Pick<LiveThreadSnapshot, "messages" | "run" | "activeRuns"> | null | undefined,
  under: T,
) {
  return useMemo(() => {
    if (!snapshot) return under;
    const ends = pilotRunEnds(snapshot.messages, activeThreadRuns(snapshot));
    if (!ends.size) return under;
    const rows = new Map(under);
    const chat = { botId, groupId, sideThreadId };
    for (const [runId, messageId] of ends)
      rows.set(messageId, [
        <PilotHistory key={`pilot-${runId}`} chat={chat} runId={runId} />,
        ...(rows.get(messageId) ?? []),
      ]);
    return rows;
  }, [snapshot, under, botId, groupId, sideThreadId]);
}
