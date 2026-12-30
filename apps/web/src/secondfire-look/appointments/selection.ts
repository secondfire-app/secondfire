import type { CalendarEntry } from "@secondfire/contracts";
import { use, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { selectedSpaceId } from "../../lib/query/rpc";
import { newLookShown } from "../look-shown";

// Calendar can also open directly. Loading the Home labels here must not change its original bundle.
let labels: Promise<typeof import("./calendar-title")> | undefined;
function loadNames() {
  labels ??= import("./calendar-title");
  return labels;
}

export function useCalendarEntries(entries: CalendarEntry[] | undefined, locale: string) {
  const names = newLookShown() ? use(loadNames()) : null;
  return useMemo(() => {
    if (!names) return entries ?? [];
    return (entries ?? []).map((entry) => {
      const title = names.calendarTitle(entry);
      return title === entry.title ? entry : { ...entry, title };
    });
  }, [entries, names, locale]);
}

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
