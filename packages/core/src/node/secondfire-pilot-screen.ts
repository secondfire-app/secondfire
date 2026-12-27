/** On a link to the screen of a bot that has Pilot on. A bot without it has none, and nothing more is asked. */
export interface PilotScreenScope {
  viewer: string;
  /** Pilot's own computer, when that is what the link shows. */
  browser?: string;
  /** The sign-in that got the link to Pilot's computer, as it was then: `<session> <last change>`. */
  session?: string;
  /** Its page opens only in the browser of that sign-in. A phone signs in without a cookie. */
  cookie?: true;
}
