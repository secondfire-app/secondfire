import { createHash } from "node:crypto";
import type { ToolProxyParams } from "@composio/core";
import type { ConnectedCalendarProvider } from "@secondfire/adapter-kit";
import { z } from "zod";
import type { connectedCalendarProvider } from "./calendar.js";

// Compensate only a write from this call, never a caller-supplied calendar event.
export async function rollbackAppointment(
  proxy: (
    request: Omit<ToolProxyParams, "connectedAccountId">,
  ) => Promise<{ status: number; data?: unknown }>,
  base: string,
  google: boolean,
  calendar: string,
  id: string,
  key: string,
) {
  if (
    !key.startsWith("callback:") ||
    [calendar, id].some((value) => !value || value === "." || value === "..")
  )
    return false;
  const token = createHash("sha256").update(key).digest("hex");
  if (google && id !== token) return false;
  const endpoint = `${base}/${encodeURIComponent(calendar)}/events/${encodeURIComponent(id)}`;
  const found = await proxy({ method: "GET", endpoint });
  if (found.status !== 200) return false;
  const event = z
    .object({
      id: z.string(),
      etag: z.string().optional(),
      "@odata.etag": z.string().optional(),
      transactionId: z.string().optional(),
      extendedProperties: z.object({ private: z.object({ rakazoRequest: z.string() }) }).optional(),
    })
    .safeParse(found.data);
  if (!event.success || event.data.id !== id) return false;
  const tag = google ? event.data.etag : event.data["@odata.etag"];
  if (
    !tag ||
    (google ? event.data.extendedProperties?.private.rakazoRequest : event.data.transactionId) !==
      token
  )
    return false;
  const removed = await proxy({
    method: "DELETE",
    endpoint,
    parameters: [{ in: "header", name: "If-Match", value: tag }],
  });
  return removed.status === 204;
}

export function appointmentRollback(
  toolsForAccount: Parameters<typeof connectedCalendarProvider>[0],
  supportsConnectedCalendar: ConnectedCalendarProvider["supportsCalendar"],
  googleUrl: string,
  graphUrl: string,
): NonNullable<ConnectedCalendarProvider["rollbackAppointment"]> {
  return async (connection, calendar, id, key, context) => {
    const connectedAccountId = connection.providerRef?.trim();
    if (!connectedAccountId || !supportsConnectedCalendar(connection)) return false;
    const tools = await toolsForAccount(connection, connectedAccountId, context);
    if (!tools) return false;
    const google = connection.externalId.toLowerCase() === "googlecalendar";
    return rollbackAppointment(
      (req) => tools.proxyExecute({ ...req, connectedAccountId }, { signal: context.signal }),
      google ? googleUrl : graphUrl,
      google,
      calendar,
      id,
      key,
    );
  };
}
