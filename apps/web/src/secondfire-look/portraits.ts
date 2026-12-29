import type { SpaceNavigation } from "@secondfire/contracts";
import { portraitValue } from "@secondfire/core";
import type { PortraitEntry, PortraitRoster } from "@secondfire/ui-web/secondfire-avatar";
import { useQueries } from "@tanstack/react-query";
import { useQueryUserId } from "../lib/query/query";
import { useNewLook } from "./look-choice";
import { rosterQuery, useLookQueries } from "./look-reads";
import { newLookShown } from "./look-shown";

const empty: PortraitRoster = new Map();

function portraits({ spaces, current }: SpaceNavigation): PortraitRoster {
  const result = new Map<string, PortraitEntry>();
  for (const space of [...spaces.filter(({ id }) => id !== current.id), current]) {
    for (const bot of space.bots) {
      result.set(bot.id, {
        source: bot.color,
        value: portraitValue(bot),
        paused: space.paused,
        status: bot.status,
      });
    }
  }
  return result;
}

/** The frame and chat already supply this roster. Opening an avatar never starts a read. */
export function usePortraits() {
  const enabled = useNewLook(useQueryUserId()) && newLookShown();
  const queries = useLookQueries();
  const reads = enabled ? [{ ...rosterQuery(queries), enabled: false, select: portraits }] : [];
  const [roster] = useQueries({ queries: reads });
  return enabled ? (roster?.data ?? empty) : null;
}
