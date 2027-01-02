import { portraitRoster } from "@secondfire/core";
import type { PortraitRoster } from "@secondfire/ui-web/secondfire-avatar";
import { useQueries } from "@tanstack/react-query";
import { useQueryUserId } from "../lib/query/query";
import { useNewLook } from "./look-choice";
import { rosterQuery, useLookQueries } from "./look-reads";
import { newLookShown } from "./look-shown";

const empty: PortraitRoster = new Map();

/** The frame and chat already supply this roster. Opening an avatar never starts a read. */
export function usePortraits() {
  const enabled = useNewLook(useQueryUserId()) && newLookShown();
  const queries = useLookQueries();
  const reads = enabled
    ? [{ ...rosterQuery(queries), enabled: false, select: portraitRoster }]
    : [];
  const [roster] = useQueries({ queries: reads });
  return enabled ? (roster?.data ?? empty) : null;
}
