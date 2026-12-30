import type { Bot, Group } from "@secondfire/contracts";
import { useState } from "react";
import type { ActivityListFilters } from "../../lib/activity-list-filters";
import { emptyActivityFilters } from "../../lib/activity-list-filters";
import { lazyComponent } from "../../lib/platform/preload-recovery";

const ActivityList = lazyComponent(() =>
  import("../../pages/space/ActivityList").then((module) => module.ActivityList),
);

/** What the bots are running, with the same list and filters as the chats' own sidebar. */
export function ChatActivity({
  bots,
  groups,
  query,
  filtersExpanded,
  onOpen,
}: {
  bots: Bot[];
  groups: Group[];
  query: string;
  filtersExpanded: boolean;
  onOpen: (path: string) => void;
}) {
  const [filters, setFilters] = useState<ActivityListFilters>(emptyActivityFilters);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  return (
    <div className="look-chats-list">
      <ActivityList
        bots={bots}
        groups={groups}
        toggledSections={closed}
        onToggleSection={(key) => {
          const next = new Set(closed);
          if (!next.delete(key)) next.add(key);
          setClosed(next);
        }}
        onOpenBot={(bot) => onOpen(`/app/${bot.id}`)}
        onOpenGroup={(group) => onOpen(`/app/g/${group.id}`)}
        filters={{ ...filters, query }}
        onFiltersChange={setFilters}
        filtersExpanded={filtersExpanded}
        filtersId="look-chats-activity-filters"
        onOpenRun={(run) => {
          const path = run.groupId ? `/app/g/${run.groupId}` : `/app/${run.botId}`;
          onOpen(
            run.waitingMessageId ? `${path}?m=${encodeURIComponent(run.waitingMessageId)}` : path,
          );
        }}
      />
    </div>
  );
}
