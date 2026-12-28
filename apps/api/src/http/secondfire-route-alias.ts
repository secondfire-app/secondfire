import { AnalyticsAppVersion, MOBILE_APP_HEADER } from "@secondfire/contracts";
import { getLogger } from "@secondfire/logging";
import type { Hono } from "hono";

// compat-shim(after v0.40.0): the installed Mac (0.38.0, 0.40.0) and iPhone (1.0.33) apps, cached
// web pages and the Johnny bridge on the host still call the old names. The count in the logs
// shows when nothing does any more.
const OLD_NAMES = [
  ["/api/koala-pilot", "/api/secondfire"],
  ["/rpc/koalaJohnny", "/rpc/secondfireJohnny"],
] as const;

const COUNT_EVERY_MS = 60 * 60 * 1000;
// Callers choose the version they report, before any session check.
const MAX_CALLERS = 50;

/** The new path for a path under an old name, or undefined when the path keeps its name. */
export function renamedPath(pathname: string): string | undefined {
  for (const [old, current] of OLD_NAMES) {
    if (pathname === old || pathname.startsWith(`${old}/`))
      return current + pathname.slice(old.length);
  }
  return undefined;
}

/** Coarse caller kind only: the phone app reports its version, everything else is counted together. */
function caller(request: Request) {
  const mobile = /^(ios|android)\/(.{1,40})$/.exec(request.headers.get(MOBILE_APP_HEADER) ?? "");
  if (mobile && AnalyticsAppVersion.safeParse(mobile[2]).success)
    return `${mobile[1]} ${mobile[2]}`;
  return (request.headers.get("user-agent") ?? "").includes("Electron/") ? "desktop" : "other";
}

/** Counts calls per old name and caller, and logs the counts at most once an hour. */
export function oldNameCounter(
  log = (calls: Record<string, number>) => getLogger().info("old route names called", { calls }),
  now = Date.now,
) {
  let counts = new Map<string, number>();
  let loggedAt: number | undefined;
  return (oldName: string, request: Request) => {
    const named = `${oldName} ${caller(request)}`;
    const key = counts.has(named) || counts.size < MAX_CALLERS ? named : `${oldName} rest`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const time = now();
    if (loggedAt !== undefined && time - loggedAt < COUNT_EVERY_MS) return;
    log(Object.fromEntries(counts));
    counts = new Map();
    loggedAt = time;
  };
}

/**
 * Serves the old names as the new ones. The request is renamed before Hono routes it, so CORS,
 * sessions, the web alias gate, body limits and handlers see only the new path.
 */
export function serveOldRouteNames(app: Hono, count = oldNameCounter()) {
  const fetch = app.fetch;
  app.fetch = (request, ...rest) => {
    const url = new URL(request.url);
    const pathname = renamedPath(url.pathname);
    if (pathname === undefined) return fetch(request, ...rest);
    count(url.pathname.split("/").slice(0, 3).join("/"), request);
    url.pathname = pathname;
    return fetch(new Request(url, request), ...rest);
  };
}
