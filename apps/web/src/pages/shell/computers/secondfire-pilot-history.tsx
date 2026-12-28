import type { ThreadSnapshot } from "@secondfire/contracts";
import { activeThreadRuns, pilotRunEnds } from "@secondfire/core";
import { pilotHistoryLine, pilotHistoryTitle } from "@secondfire/i18n/secondfire-pilot-history";
import { Collapsible, CollapsibleContent, CollapsibleTrigger, cn } from "@secondfire/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { useMemo } from "react";
import { useSpaceQueries } from "../../../lib/query/query";

type Chat = { botId?: string; groupId?: string; sideThreadId?: string };

/** What Pilot did in one piece of work: one line under its last message, open on a click. */
export function PilotHistory({ chat, runId }: { chat: Chat; runId: string }) {
  const queries = useSpaceQueries();
  const { data } = useQuery(queries.pilot.history.queryOptions({ input: { ...chat, runId } }));
  if (!data?.length) return null;
  return (
    <Collapsible
      data-testid="pilot-history"
      className="mt-2 w-full max-w-lg rounded-2xl bg-card text-body text-foreground"
    >
      <CollapsibleTrigger className="group flex min-h-10 w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-2 text-start font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {pilotHistoryTitle(data.length)}
        <ChevronDown
          aria-hidden
          size={15}
          className="shrink-0 text-muted-foreground transition-transform duration-150 group-data-panel-open:rotate-180 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol className="px-4 pb-1">
          {data.map((entry) => {
            const line = pilotHistoryLine(entry);
            return (
              <li
                key={entry.id}
                className="grid grid-cols-[3.25rem_minmax(0,1fr)_auto] gap-x-2 border-t border-border py-2.5"
              >
                <time
                  dateTime={entry.at}
                  className="text-body-sm text-muted-foreground tabular-nums"
                >
                  {line.time}
                </time>
                <div className="min-w-0 wrap-anywhere">
                  <div>{line.action}</div>
                  <div className="flex flex-wrap gap-x-3 text-body-sm text-muted-foreground">
                    <bdi>{line.site}</bdi>
                    {line.answer ? <span>{line.answer}</span> : null}
                  </div>
                </div>
                <div
                  className={cn(
                    "max-w-32 text-end text-body-sm",
                    line.uncertain ? "font-medium text-warning" : "text-muted-foreground",
                  )}
                >
                  {line.result}
                </div>
              </li>
            );
          })}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Adds the history of each finished Pilot work to what a chat shows under its messages. */
export function usePilotHistories(
  { botId, groupId, sideThreadId }: Chat,
  snapshot: Pick<ThreadSnapshot, "messages" | "run" | "activeRuns"> | null | undefined,
  under?: ReadonlyMap<string, ReactNode[]>,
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
