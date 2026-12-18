/** How many fresh links in a row may replace a refused screen page before its error stays. */
export const SCREEN_RELINK_TRIES = 3;

/**
 * A screen page the proxy refused (an expired or revoked link) loads again by itself once the
 * API hands out a different link. A reload made while renewal was busy can only load the old
 * link, and the stream key ignores the token, so without this the error outlives the fix.
 * Unreachable pages (no HTTP answer) are not refusals: a new token cannot help them.
 */
export function createScreenRelink() {
  let refusedUrl: string | null = null;
  let tries = 0;
  return {
    /** The page answered this HTTP status for `url`. */
    answered(url: string, status: number | undefined) {
      if (status !== undefined && status >= 400 && status < 500) refusedUrl = url;
    },
    /** Whether `url` is a fresh link for a refused page, worth loading without a tap. */
    take(url: string | null) {
      if (!refusedUrl || !url || url === refusedUrl || tries >= SCREEN_RELINK_TRIES) return false;
      refusedUrl = null;
      tries += 1;
      return true;
    },
    /** The screen connected, or someone pressed Reconnect: start over. */
    reset() {
      refusedUrl = null;
      tries = 0;
    },
  };
}
