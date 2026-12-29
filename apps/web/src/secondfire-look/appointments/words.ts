import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import type { HomeAppointment } from "@secondfire/core/secondfire-home";
import { clockText, minuteText } from "@secondfire/i18n/secondfire-home";
import { calendarTitle } from "./calendar-title";

export function laterTime({ at, distant }: NonNullable<HomeAppointment["laterEnd"]>) {
  const day = new Intl.DateTimeFormat(
    i18n.locale,
    distant
      ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
      : { weekday: "long" },
  ).format(at);
  const end = clockText(at);
  return at.getHours() === 1
    ? t({
        message: `${day} at ${end}`,
        context: "appointment ending between one and two in the morning",
      })
    : t({ message: `${day} at ${end}`, context: "appointment ending on a later day" });
}

export function appointmentWords(item: HomeAppointment) {
  const name = t({ message: "Appointments", context: "on the timeline" });
  const title =
    calendarTitle(item).trim() || t({ message: "Appointment", context: "untitled calendar entry" });
  if (item.laterEnd) {
    const end = laterTime(item.laterEnd);
    const until = t({ message: `Until ${end}`, context: "appointment ending on a later day" });
    if (item.continues || item.from === null) return { name, title, time: until, span: until };
    const time = minuteText(item.from);
    return { name, title, time, span: `${time} – ${end}`, sideNote: until };
  }
  if (item.continues && item.until !== null) {
    const end = minuteText(item.until);
    const time =
      item.until >= 60 && item.until < 120
        ? t({ message: `Until ${end}`, context: "ends between one and two in the morning" })
        : t`Until ${end}`;
    return { name, title, time, span: time };
  }
  const time =
    item.from === null
      ? t({ message: "All day", context: "calendar entry time" })
      : minuteText(item.from);
  const span = item.until === null ? time : `${time} – ${minuteText(item.until)}`;
  return { name, title, time, span };
}

/** Only an identifier crosses the route. Calendar resolves it from its own authorized read. */
export function appointmentState(spaceId: string | undefined, id: string) {
  return { homeAppointment: { spaceId, id } };
}
