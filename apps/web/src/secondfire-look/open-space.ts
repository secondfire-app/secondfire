import { use } from "react";
import { useNavigate } from "react-router-dom";
import { getSnapshot as getCallSnapshot } from "../lib/calls/call-session";
import { speaker } from "../lib/calls/tts";
import { queryClient, spaceQueries, useQueryUserId } from "../lib/query/query";
import { selectedSpaceId, selectSpace } from "../lib/query/rpc";
import { leaveOrganization } from "../lib/spaces/organizations";
import { PendingEdit } from "./decisions/edit-navigation";
import { useWindowSpaceId } from "./look-reads";
import { canLeaveCall } from "./switch-call";

/** Opens a page of a Space, changing Space first when it is not the one on screen. */
export function useOpenSpace() {
  const navigate = useNavigate();
  const userId = useQueryUserId();
  const selected = useWindowSpaceId();
  const pending = use(PendingEdit);
  return async function open(spaceId: string, path = "/app") {
    // Defer the whole switch, including the Space used by subsequent reads.
    if (pending?.current) return pending.current(() => void open(spaceId, path));
    const from =
      selected ?? queryClient.getQueryData(spaceQueries(userId, null).me.queryKey())?.spaceId;
    if (spaceId !== from) {
      if (getCallSnapshot() && !(await canLeaveCall())) return;
      if (selectedSpaceId() !== selected) return;
      if (!selectSpace(spaceId)) return;
      void leaveOrganization(userId, from, spaceId);
      speaker.stop();
    }
    navigate(path);
  };
}
