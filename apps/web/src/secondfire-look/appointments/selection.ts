import type { CalendarEntry } from "@secondfire/contracts";
import { useState } from "react";
import { useLocation } from "react-router-dom";
import { selectedSpaceId } from "../../lib/query/rpc";
import { newLookShown } from "../look-shown";

export function useCalendarSelection(entries: readonly CalendarEntry[] | undefined) {
  const { state, key } = useLocation();
  const [picked, pick] = useState<CalendarEntry | null>(null);
  const [dismissed, dismiss] = useState<string>();
  const target = newLookShown() && dismissed !== key ? state?.homeAppointment : undefined;
  const entry =
    target && target.spaceId === selectedSpaceId()
      ? entries?.find(({ id }) => id === target.id)
      : undefined;
  const select = (value: CalendarEntry | null) => {
    if (target) dismiss(key);
    pick(value);
  };
  return [picked ?? entry ?? null, select] as const;
}
