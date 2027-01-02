import "../portrait.css";
import "../motion.css";
import "./look-frame.css";
import "../look-button.css";
import type { Space } from "@secondfire/contracts";
import { needsYou } from "@secondfire/core/secondfire-home";
import { useQuery } from "@tanstack/react-query";
import { Suspense, useEffect, useLayoutEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { authClient } from "../../lib/auth/auth";
import { applyAccountCapabilities } from "../../lib/bootstrap";
import { desktopBridge } from "../../lib/platform/desktop";
import { lazyComponent } from "../../lib/platform/preload-recovery";
import { useLab } from "../../lib/use-lab";
import { ChatList } from "../chats/chat-list";
import { chatListReplacesSidebar } from "../chats/replaces-sidebar";
import { useCompanyRequests } from "../company/use-company-requests";
import { cardsQuery, rosterQuery, useLookQueries, useWindowSpaceId } from "../look-reads";
import { watchLookMotion } from "../motion";
import { CreditsNotice } from "./credits-notice";
import { PageDialogs } from "./page-dialogs";
import { sectionAt, showsChats } from "./section";
import { SectionBar } from "./section-bar";
import { TopBar } from "./top-bar";

const NO_SPACES: readonly Space[] = [];
const PointAskOffer = lazyComponent(() =>
  import("../../pages/shell/sidebar/PointAskOffer").then((m) => m.PointAskOffer),
);

/** What surrounds every page in the new look: the Space and the search above, the sections beside. */
export function LookFrame() {
  useLayoutEffect(watchLookMotion, []);
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const section = sectionAt(pathname, params);
  const chats = showsChats(pathname, params);
  const queries = useLookQueries();
  const spaceId = useWindowSpaceId();
  const me = useQuery(queries.me.queryOptions()).data;
  // The chats follow the roster themselves and leave it here (useShellInFrame).
  const rosterRead = useQuery({ ...rosterQuery(queries), enabled: !chats });
  const roster = rosterRead.data;
  const cardPage = useLab("dashboard");
  const cards = useQuery({ ...cardsQuery(queries), enabled: cardPage });
  const company = useCompanyRequests(queries, cardPage, rosterRead.isError ? undefined : roster);
  const showCount =
    section !== "home" && cardPage && !cards.isError && roster && !rosterRead.isError;
  const local = showCount && cards.data ? needsYou(cards.data) : null;
  useEffect(() => {
    // The chats apply the account their own first read brings.
    if (me && !chats) applyAccountCapabilities(me);
  }, [me, chats]);
  // The names stay up while the Space just opened is read, or the bar would go blank.
  const [spaces, setSpaces] = useState(roster?.spaces ?? NO_SPACES);
  if (roster && roster.spaces !== spaces) setSpaces(roster.spaces);
  const user = authClient.useSession().data?.user;
  const currentSpaceId = spaceId ?? me?.spaceId ?? null;
  return (
    <>
      <TopBar
        spaces={spaces}
        currentSpaceId={currentSpaceId}
        canCreateSpace={me !== undefined && !me.webAliasRestricted}
        waiting={
          local && !company.pending && !company.failed ? local.count + company.links.length : 0
        }
      />
      <SectionBar section={section} person={user ?? {}} />
      <ChatList />
      {chatListReplacesSidebar() && desktopBridge()?.pointAskSettings?.setup && (
        <Suspense fallback={null}>
          {/* The sidebar held the Mac app's shortcut setup, and the list took its place. */}
          <PointAskOffer visible={false} />
        </Suspense>
      )}
      <CreditsNotice silent={chats} />
      {chats ? null : (
        <PageDialogs me={me} roster={roster} queries={queries} spaceId={currentSpaceId} />
      )}
    </>
  );
}
