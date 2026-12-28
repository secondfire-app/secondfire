import "./look-frame.css";
import "../look-button.css";
import type { Space } from "@secondfire/contracts";
import { needsYou } from "@secondfire/core/secondfire-home";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { authClient } from "../../lib/auth/auth";
import { applyAccountCapabilities } from "../../lib/bootstrap";
import { selectedSpaceId, selectSpace } from "../../lib/query/rpc";
import { useEventListener } from "../../lib/use-event-listener";
import { useLab } from "../../lib/use-lab";
import {
  cardsQuery,
  rosterQuery,
  useBotsAtScreen,
  useLookQueries,
  useWindowSpaceId,
} from "../look-reads";
import { CreditsNotice } from "./credits-notice";
import { PageDialogs } from "./page-dialogs";
import { sectionAt, showsChats } from "./section";
import { SectionBar } from "./section-bar";
import { TopBar } from "./top-bar";

const NO_SPACES: readonly Space[] = [];

/** What surrounds every page in the new look: the Space and the search above, the sections beside. */
export function LookFrame() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const section = sectionAt(pathname, params);
  const chats = showsChats(pathname, params);
  const queries = useLookQueries();
  const spaceId = useWindowSpaceId();
  const me = useQuery(queries.me.queryOptions()).data;
  // The chats follow the roster themselves and leave it here (useShellInFrame).
  const roster = useQuery({ ...rosterQuery(queries), enabled: !chats }).data;
  const cardPage = useLab("dashboard");
  const cards = useQuery({ ...cardsQuery(queries), enabled: cardPage }).data;
  // Home says itself what waits for the person, so there the bar above neither reads it nor shows it.
  const outsideHome = section === "home" ? undefined : roster;
  const screens = useBotsAtScreen(queries, outsideHome);
  useEffect(() => {
    // The chats apply the account their own first read brings.
    if (me && !chats) applyAccountCapabilities(me);
  }, [me, chats]);
  // The pages inside ask for the selected Space, which another tab may have changed meanwhile.
  useEventListener(window, "focus", () => {
    if (spaceId && selectedSpaceId() !== spaceId) selectSpace(spaceId);
  });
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
        waiting={cardPage && cards && outsideHome ? needsYou(cards, screens) : null}
      />
      <SectionBar
        section={section}
        links={me?.navLinks ?? []}
        spaceId={currentSpaceId}
        botCount={roster?.current.bots.length}
        person={user ?? {}}
      />
      <CreditsNotice silent={chats} />
      {chats ? null : (
        <PageDialogs me={me} roster={roster} queries={queries} spaceId={currentSpaceId} />
      )}
    </>
  );
}
