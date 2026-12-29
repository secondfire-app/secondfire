import { z } from "zod";
import type { DesktopRecentBot } from "./desktop.js";

// What the desktop app shows outside its window: in the menu bar and around the camera
// housing. The signed-in page composes it, already translated, so the main process holds
// no session and reads no server. It decides only when any of it may show.

export const DESKTOP_ACTIVITY_REQUESTS = 4;
export const DESKTOP_ACTIVITY_JOBS = 5;

const text = z.string().max(200);
const id = z.string().min(1).max(200);
const icon = z
  .string()
  .max(6500)
  .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/)
  .optional();

const since = z.number().int().min(0).optional();

const desktopActivitySchema = z.object({
  labels: z.object({
    needsYou: text,
    /** The way to every request, with their number. */
    all: text,
    working: text,
    open: text,
    notNow: text,
    close: text,
    showInNotch: text,
    openApp: text,
    quit: text,
    /** The unit after the minutes something has waited or worked. */
    minutes: text,
  }),
  waiting: z.number().int().min(0).max(9999),
  /** The page is one that holds back a request of its own accord while it is in front. */
  quiet: z.boolean(),
  /** The request already open on the page, not to be repeated beside it. */
  shown: id.optional(),
  requests: z
    .array(z.object({ id, title: text, bot: text, detail: text, from: text, since, icon }))
    .max(DESKTOP_ACTIVITY_REQUESTS),
  working: z
    .array(z.object({ id, name: text, detail: text, since, icon }))
    .max(DESKTOP_ACTIVITY_JOBS),
});

export type DesktopActivity = z.infer<typeof desktopActivitySchema>;

/**
 * All that the menu bar, the Dock and the camera housing show of one account, from reads that
 * began after `round` was given. It comes whole, so nothing in it is older than the rest.
 */
export const desktopReportSchema = z.object({
  round: z.number().int().min(0),
  /** Unread chats, for the Dock. */
  unread: z.number().int().min(0),
  /** The menu's recent bots. The desktop app checks each as it does those of its own menu. */
  bots: z.array(z.custom<DesktopRecentBot>()),
  /** `null` gives the menu back to an account that uses the current look. */
  activity: desktopActivitySchema.nullable(),
});

export type DesktopReport = z.infer<typeof desktopReportSchema>;

/** What a click asks the page to open: `app`, `all`, `request:<id>` or `job:<id>`. */
export type DesktopActivityTarget = string;

export type DesktopActivityBridge = {
  /**
   * Empties all that shows and answers the round to report in, or a negative number while nothing
   * may show. What is reported must be asked of the server after this answer.
   */
  begin: () => Promise<number>;
  /**
   * Begins too, for an account that uses the current look, and answers `null` when the menu
   * already follows it.
   */
  leave: () => Promise<number | null>;
  /** The person begins to sign out or to change account: nothing shows until another page loads. */
  depart: () => Promise<void>;
  /** Shows a report, or answers false when its round is over. */
  set: (report: DesktopReport) => Promise<boolean>;
  onOpen: (listener: (target: DesktopActivityTarget) => void) => () => void;
  /** What shows has to be read anew, as after a lock or in another window: begin again. */
  onRead: (listener: () => void) => () => void;
};
