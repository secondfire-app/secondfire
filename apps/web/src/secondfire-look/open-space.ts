import { useNavigate } from "react-router-dom";
import { getSnapshot as getCallSnapshot } from "../lib/calls/call-session";
import { speaker } from "../lib/calls/tts";
import { useQueryUserId } from "../lib/query/query";
import { selectSpace } from "../lib/query/rpc";
import { leaveOrganization, openOrganizationSpace } from "../lib/spaces/organizations";
import { useWindowSpaceId } from "./look-reads";

/** Opens a page of a Space, changing Space first when it is not the one on screen. */
export function useOpenSpace() {
  const navigate = useNavigate();
  const userId = useQueryUserId();
  const from = useWindowSpaceId();
  return (spaceId: string, path = "/app") => {
    if (spaceId !== from) {
      // A call belongs to its Space, so leaving during one reloads the page, as in the chats.
      if (from && getCallSnapshot()) {
        void openOrganizationSpace(userId, spaceId, path);
        return;
      }
      if (!selectSpace(spaceId)) return;
      void leaveOrganization(userId, from, spaceId);
      speaker.stop();
    }
    navigate(path);
  };
}
