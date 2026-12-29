import { t } from "@lingui/core/macro";
import type { HomeAppointment } from "@secondfire/core/secondfire-home";
import { minuteText } from "@secondfire/i18n/secondfire-home";
import { calendarTitle } from "./calendar-title";

export function appointmentWords(item: HomeAppointment) {
  const name = t({ message: "Appointments", context: "on the timeline" });
  const title =
    calendarTitle(item).trim() || t({ message: "Appointment", context: "untitled calendar entry" });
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
