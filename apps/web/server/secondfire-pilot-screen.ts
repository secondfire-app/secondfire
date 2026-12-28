import type {
  IncomingHttpHeaders,
  IncomingMessage,
  OutgoingHttpHeaders,
  ServerResponse,
} from "node:http";
import type { ScreenProxyTarget } from "@secondfire/core/node/screen-capability";
import {
  openScreenCapability,
  SCREEN_VISITOR_HEADER,
} from "@secondfire/core/node/screen-capability";
import type {
  PilotScreenAnswer,
  PilotScreenUse,
} from "@secondfire/core/node/secondfire-pilot-screen";
import {
  isScreenPage,
  SCREEN_KEY_HEADER,
  SCREEN_TICKET_PARAM,
} from "@secondfire/core/node/secondfire-pilot-screen";
import { screenUpdateText } from "@secondfire/i18n/secondfire-screen-update";

/** One request on a screen link, as only this server can tell it. */
export type PilotVisit = { use: PilotScreenUse; cookies?: string; key?: string };

const pilotOf = (url: string | undefined, secret: string) =>
  openScreenCapability(url, secret)?.scope.pilot;
const isPilotScreen = (url: string | undefined, secret: string) =>
  pilotOf(url, secret)?.browser !== undefined;
const keyOf = ({ headers }: Pick<IncomingMessage, "headers">) => {
  const key = headers[SCREEN_KEY_HEADER];
  return typeof key === "string" && key ? key : undefined;
};

/** Who asks for this, and what for. */
export const pilotVisit = (req: IncomingMessage, url: string, probe: boolean): PilotVisit => ({
  use: pilotUse(req.method, url, probe),
  cookies: req.headers.cookie,
  key: keyOf(req),
});

/**
 * An app from before links had a key opens the page without one, as anything else does that only has the link. It gets
 * a page that says what to do instead of the screen. The app takes that page for a screen that is there, since it shows
 * a page that says nothing of itself as a broken connection after a while. An app on Android never shows a key, however
 * new it is, and is told so.
 */
export function askedToUpdate(req: IncomingMessage, res: ServerResponse, secret: string) {
  const url = req.url ?? "";
  if (pilotUse(req.method, url, false) !== "page" || keyOf(req)) return false;
  if (!pilotOf(url, secret)?.key) return false;
  const { lang, text } = screenUpdateText(
    req.headers["accept-language"],
    req.headers["user-agent"],
  );
  res.writeHead(200, {
    ...PRIVATE,
    "content-type": "text/html; charset=utf-8",
    "content-security-policy":
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'",
  });
  res.end(`<!doctype html>
<html lang="${lang}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 0 24px; box-sizing: border-box;
    font: 17px system-ui, sans-serif; text-align: center; color-scheme: light dark; }
</style>
<p>${text}</p>
<script>window.ReactNativeWebView?.postMessage('{"rakazoScreen":"connected"}');</script>
</html>`);
  return true;
}

/** What a request through HTTP is for. Only one that reads the page opens it. */
const pilotUse = (method: string | undefined, url: string, probe: boolean): PilotScreenUse =>
  probe ? "probe" : method === "GET" && isScreenPage(url) ? "page" : "asset";

/** What the API is told besides about Pilot's own screen. About any other one, nothing. */
export function askPilotScreen(
  url: string,
  secret: string,
  visit: PilotVisit | undefined,
): { headers?: Record<string, string>; body?: Pick<PilotVisit, "use"> } {
  if (!visit || !isPilotScreen(url, secret)) return {};
  const { use, cookies } = visit;
  // Only opening the page needs the key. Whatever is asked again later goes by the person and what they may see.
  const key = use === "page" && visit.key;
  if (!isScreenPage(url)) return { body: { use } };
  return {
    body: { use },
    headers: {
      ...(cookies && { [SCREEN_VISITOR_HEADER]: cookies }),
      ...(key && { [SCREEN_KEY_HEADER]: key }),
    },
  };
}

/** Nothing of Pilot's own screen is kept by a browser, or told to another site. */
const PRIVATE = {
  "cache-control": "no-store, no-transform",
  "referrer-policy": "no-referrer",
};
export const pilotScreenHeaders = (url: string | undefined, secret: string): OutgoingHttpHeaders =>
  isPilotScreen(url, secret) ? PRIVATE : {};

/** The computer sends whoever looks at Pilot's screen nowhere else: a phone may take what it shows along. */
export function staysHere(headers: IncomingHttpHeaders, url: string | undefined, secret: string) {
  if (isPilotScreen(url, secret)) for (const name of ["location", "refresh"]) delete headers[name];
  return headers;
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
