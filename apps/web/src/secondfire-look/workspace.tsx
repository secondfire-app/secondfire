import { Portraits } from "@secondfire/ui-web/secondfire-avatar";
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useState } from "react";
import { Outlet, useLocation, useSearchParams } from "react-router-dom";
import { applyAccountCapabilities } from "../lib/bootstrap";
import { queryClient, spaceQueries, useQueryUserId } from "../lib/query/query";
import { SPACE_SELECTED_EVENT, selectedSpaceId } from "../lib/query/rpc";
import { SpaceRpcProvider } from "../lib/query/space-rpc";
import { Decisions } from "./decisions/undo";
import { LookFailed } from "./frame/frame-slot";
import { showsChats } from "./frame/section";
import { HomeFiles, useHomeFiles } from "./home-files";
import { useWindowSpaceId } from "./look-reads";
import { newLookShown } from "./look-shown";
import { usePortraits } from "./portraits";
import { SwitchCall } from "./switch-call";
import { bindWindowSpace } from "./window-space";

/** Keep the same outlet across changes of look, including while a chat has an open call. */
export function Workspace() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  useState(() => bindWindowSpace(selectedSpaceId()));
  const selected = useWindowSpaceId();
  const portraits = usePortraits();
  const files = useHomeFiles(pathname, selected);
  if (newLookShown() && !selected && !showsChats(pathname, params)) return <DefaultSpace />;
  return (
    <SpaceRpcProvider spaceId={selected}>
      <Portraits value={portraits}>
        <SwitchCall />
        <HomeFiles value={files}>
          <Decisions>
            <Outlet />
          </Decisions>
        </HomeFiles>
      </Portraits>
    </SpaceRpcProvider>
  );
}

function DefaultSpace() {
  const userId = useQueryUserId();
  const account = useQuery({
    ...spaceQueries(userId, null).me.queryOptions(),
    refetchOnMount: true,
  });
  const me = account.data;
  useLayoutEffect(() => {
    if (!me || selectedSpaceId() || me.userId !== userId) return;
    queryClient.setQueryData(spaceQueries(userId, me.spaceId).me.queryKey(), me);
    applyAccountCapabilities(me);
    bindWindowSpace(me.spaceId);
    window.dispatchEvent(new Event(SPACE_SELECTED_EVENT));
  }, [me, userId]);
  return account.isError || account.isPaused ? <LookFailed /> : null;
}
