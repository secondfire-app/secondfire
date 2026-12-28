import type { OutgoingHttpHeaders } from "node:http";
import type { ScreenProxyTarget } from "@secondfire/core/node/screen-capability";
import {
  openScreenCapability,
  SCREEN_PROXY_TTL_MS,
  SCREEN_VISITOR_HEADER,
} from "@secondfire/core/node/screen-capability";
import type {
  PilotScreenAnswer,
  PilotScreenUse,
} from "@secondfire/core/node/secondfire-pilot-screen";
import {
  isScreenPage,
  SCREEN_DEVICE_COOKIE,
  SCREEN_TICKET_PARAM,
} from "@secondfire/core/node/secondfire-pilot-screen";

/** One request on a screen link, as only this server can tell it. */
export type PilotVisit = { use: PilotScreenUse; cookies?: string };

const isPilotScreen = (url: string | undefined, secret: string) =>
  openScreenCapability(url, secret)?.scope.pilot?.browser !== undefined;

/** What a request through HTTP is for. Only one that reads the page opens it. */
export const pilotUse = (
  method: string | undefined,
  url: string,
  probe: boolean,
): PilotScreenUse => (probe ? "probe" : method === "GET" && isScreenPage(url) ? "page" : "asset");

/** What the API is told besides about Pilot's own screen. About any other one, nothing. */
export function askPilotScreen(
  url: string,
  secret: string,
  visit: PilotVisit | undefined,
): { headers?: Record<string, string>; body?: Pick<PilotVisit, "use"> } {
  if (!visit || !isPilotScreen(url, secret)) return {};
  const { use, cookies } = visit;
  return {
    body: { use },
    ...(cookies && isScreenPage(url) && { headers: { [SCREEN_VISITOR_HEADER]: cookies } }),
  };
}

/** Nothing of Pilot's own screen is kept by a browser, or told to another site. */
export function pilotScreenHeaders(
  url: string | undefined,
  secret: string,
  target: (ScreenProxyTarget & PilotScreenAnswer) | null,
): OutgoingHttpHeaders {
  if (!isPilotScreen(url, secret)) return {};
  const device = target?.device;
  return {
    "cache-control": "no-store, no-transform",
    "referrer-policy": "no-referrer",
    ...(device && {
      "set-cookie": `${SCREEN_DEVICE_COOKIE}=${device}; Path=/novnc/; HttpOnly; SameSite=Strict; Max-Age=${SCREEN_PROXY_TTL_MS / 1_000}`,
    }),
  };
}

/** The page of the screen shows its ticket as it connects. It is not in the link, and opens nothing twice. */
export function withScreenTicket(html: string, { ticket }: ScreenProxyTarget & PilotScreenAnswer) {
  if (!ticket) return html;
  const script = `<script>
(() => {
  const Socket = window.WebSocket;
  window.WebSocket = class extends Socket {
    constructor(url, protocols) {
      const at = new URL(url, window.location.href);
      at.searchParams.set(${JSON.stringify(SCREEN_TICKET_PARAM)}, ${JSON.stringify(ticket)});
      super(at.href, protocols);
    }
  };
})();
</script>`;
  return html.replace(/<head>|<script\b/i, (first) =>
    first.startsWith("<head") ? `${first}${script}` : `${script}${first}`,
  );
}
