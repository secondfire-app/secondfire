import { t } from "@lingui/core/macro";
import type { HomeAppointment } from "@secondfire/core/secondfire-home";
import { minuteText } from "@secondfire/i18n/secondfire-home";

export function appointmentWords(item: HomeAppointment) {
  const name = t({ message: "Appointments", context: "on the timeline" });
  const title =
    item.title.trim() || t({ message: "Appointment", context: "untitled calendar entry" });
  const time =
    item.from === null
      ? t({ message: "All day", context: "calendar entry time" })
      : item.continues
        ? t`Started earlier`
        : minuteText(item.from);
  const span = item.until === null ? time : `${time} – ${minuteText(item.until)}`;
  return { name, title, time, span };
}

/** Only an identifier crosses the route. Calendar resolves it from its own authorized read. */
export function appointmentState(spaceId: string | undefined, id: string) {
  return { homeAppointment: { spaceId, id } };
}
