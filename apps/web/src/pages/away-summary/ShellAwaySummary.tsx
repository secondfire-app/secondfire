import { useSidebar } from "@rakazo/ui-web";
import type { NavigateFunction } from "react-router-dom";
import { useMatch } from "react-router-dom";
import { useQueryUserId, useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { AwaySummaryCard, AwaySummaryPage, awaySummaryChatPath } from "./AwaySummaryPage";
import { useAwaySummary } from "./use-away-summary";

export type ShellRoute = { memory?: boolean; awaySummary?: boolean };
type Props = {
  navigate: NavigateFunction;
  setMobileSidebarOpen: (open: boolean) => void;
  botId?: string;
  groupId?: string;
  card?: boolean;
};
function useSummary(open: boolean) {
  return useAwaySummary(useSpaceRpc(), useSpaceQueries(), Boolean(useQueryUserId()), open);
}

/** The shell retains its chat; the fork owns summary state, card and navigation. */
export function ShellAwaySummary(props: Props) {
  const active = Boolean(useMatch("/app/away"));
  if (props.card) return <SummaryCard {...props} active={active} />;
  return active ? <SummaryPage {...props} /> : null;
}
function SummaryCard({ navigate, setMobileSidebarOpen, active }: Props & { active: boolean }) {
  const { state, isMobile } = useSidebar();
  const away = useSummary(false);
  return (
    <AwaySummaryCard
      summary={away.summary}
      active={active}
      mini={state === "collapsed" && !isMobile}
      onOpen={() => {
        setMobileSidebarOpen(false);
        navigate("/app/away");
      }}
    />
  );
}
function SummaryPage({ navigate, botId, groupId, setMobileSidebarOpen }: Props) {
  const { isMobile } = useSidebar();
  const away = useSummary(true);
  const previousChat = groupId ? `/app/g/${groupId}` : botId ? `/app/${botId}` : "/app";
  return (
    <AwaySummaryPage
      summary={away.summary}
      onAcknowledge={async () => {
        const next = await away.acknowledge();
        if (!next.rows.length) navigate(previousChat);
      }}
      onOpen={(row) => navigate(awaySummaryChatPath(row))}
      onBack={() => {
        navigate(previousChat);
        if (isMobile) setMobileSidebarOpen(true);
      }}
    />
  );
}
