import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useState } from "react";
import { Outlet, useLocation, useSearchParams } from "react-router-dom";
import { applyAccountCapabilities } from "../lib/bootstrap";
import { queryClient, spaceQueries, useQueryUserId } from "../lib/query/query";
import { SPACE_SELECTED_EVENT, selectedSpaceId } from "../lib/query/rpc";
import { SpaceRpcProvider } from "../lib/query/space-rpc";
import { LookFailed } from "./frame/frame-slot";
import { showsChats } from "./frame/section";
import { useWindowSpaceId } from "./look-reads";
import { newLookShown } from "./look-shown";
import { SwitchCall } from "./switch-call";
import { bindWindowSpace } from "./window-space";

/** Keep the same outlet across changes of look, including while a chat has an open call. */
export function Workspace() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const userId = useQueryUserId();
  const look = newLookShown();
  useState(() => bindWindowSpace(selectedSpaceId()));
  const selected = useWindowSpaceId();
  const resolveDefault = look && !selected && !showsChats(pathname, params);
  const account = useQuery({
    ...spaceQueries(userId, null).me.queryOptions(),
    enabled: resolveDefault,
    refetchOnMount: true,
  });
  const me = account.data;
  useLayoutEffect(() => {
    if (!resolveDefault || !me || selectedSpaceId() || me.userId !== userId) return;
    queryClient.setQueryData(spaceQueries(userId, me.spaceId).me.queryKey(), me);
    applyAccountCapabilities(me);
    bindWindowSpace(me.spaceId);
    window.dispatchEvent(new Event(SPACE_SELECTED_EVENT));
  }, [resolveDefault, me, userId]);
  if (resolveDefault) return account.isError || account.isPaused ? <LookFailed /> : null;
  return (
    <SpaceRpcProvider spaceId={selected}>
      <SwitchCall />
      <Outlet />
    </SpaceRpcProvider>
  );
}
