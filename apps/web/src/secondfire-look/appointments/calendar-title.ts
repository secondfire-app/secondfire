import { t } from "@lingui/core/macro";
import type { CalendarEntry } from "@secondfire/contracts";
import { meetingPlatformNames } from "@secondfire/core";

/** Only calendar.ts's generated meeting titles carry platform identifiers. Keep user entries intact. */
export function calendarTitle({ source, title }: Pick<CalendarEntry, "source" | "title">) {
  if (source === "meeting_booking")
    return t({ message: "Scheduled meeting", context: "calendar booking" });
  if (source !== "meeting" || !title.startsWith("Meeting (")) return title;
  const platform = Object.entries(meetingPlatformNames).find(
    ([id]) => title === `Meeting (${id})`,
  )?.[1];
  return platform
    ? t`Meeting on ${platform}`
    : t({ message: "Meeting", context: "calendar session" });
}
