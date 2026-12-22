import type { MobileMe } from "../api/mobile-types";
import { rpcQuery } from "../query/query";
import { useScreenQuery } from "../query/screen-query";

/**
 * The people a group chat can mention. The restricted web address refuses this list, so there it
 * is neither asked for nor shown from an earlier read.
 */
export function useGroupPeople(
  inGroup: boolean,
  me: Pick<MobileMe, "spaceId" | "webAliasRestricted"> | undefined,
) {
  const allowed = inGroup && Boolean(me?.spaceId) && !me?.webAliasRestricted;
  const { data } = useScreenQuery(rpcQuery("spaces/members/list", { spaceId: me?.spaceId ?? "" }), {
    enabled: allowed,
  });
  return allowed ? data?.members : undefined;
}
