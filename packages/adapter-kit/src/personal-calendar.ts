import type { CalendarOperation, CalendarResponse } from "@secondfire/contracts";
import type { AdapterContext, ConnectedConnector } from "./types.js";

export type ConnectedCalendarOperation = Extract<
  CalendarOperation,
  {
    action: "list_calendars" | "list_calendar_events" | "create_calendar_event";
  }
>;

/** The caller has resolved an exact connected account in the run's Space. */
export interface ConnectedCalendarProvider {
  // SECONDFIRE: phone-callbacks
  rollbackAppointment?(
    connection: ConnectedConnector,
    calendarId: string,
    eventId: string,
    key: string,
    context: AdapterContext,
  ): Promise<boolean>;
  supportsCalendar(connection: ConnectedConnector): boolean;
  calendar(
    connection: ConnectedConnector,
    operation: ConnectedCalendarOperation,
    idempotencyKey: string,
    context: AdapterContext,
  ): Promise<CalendarResponse>;
}
