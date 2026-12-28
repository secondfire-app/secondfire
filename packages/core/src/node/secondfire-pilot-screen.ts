/** On a link to the screen of a bot that has Pilot on. A bot without it has none, and nothing more is asked. */
export interface PilotScreenScope {
  viewer: string;
  /** Pilot's own computer, when that is what the link shows. */
  browser?: string;
  /** The sign-in that got the link to Pilot's computer, as it was then: `<session> <last change>`. */
  session?: string;
  /** Its page opens only in the browser of that sign-in. */
  cookie?: true;
  /** The app of a phone signs in without a cookie: its page opens only with the key this is the hash of. */
  key?: string;
}

/** That key, which the app got beside the link. It is shown as the page is opened, and is in no address. */
export const SCREEN_KEY_HEADER = "x-secondfire-screen-key";
/** On the connection of a screen's page, whose sandbox lets it send no cookie. */
export const SCREEN_TICKET_PARAM = "ticket";

/**
 * What a request on a link to Pilot's own screen is for, told by the web server. `page`: opens it, and gets a
 * ticket. `socket`: the connection of that page, which takes the ticket. `recheck`: one of the two is still open.
 * `probe`: only asks whether the page would open. `asset`: what the page loads besides, which shows nothing.
 */
export type PilotScreenUse = "page" | "socket" | "recheck" | "probe" | "asset";
export const isScreenPage = (path: string) => /\.html(\?|$)/.test(path);

/** What the API adds for a page that opens. It does not reach the computer. */
export interface PilotScreenAnswer {
  /** Opens one connection, once, right away. */
  ticket?: string;
}
