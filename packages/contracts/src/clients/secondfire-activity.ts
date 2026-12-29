import { z } from "zod";

// What the desktop app shows outside its window: in the menu bar and around the camera
// housing. The signed-in page composes it, already translated, so the main process holds
// no session, reads no server and decides nothing.

export const DESKTOP_ACTIVITY_REQUESTS = 4;
export const DESKTOP_ACTIVITY_JOBS = 5;

const text = z.string().max(200);
const id = z.string().min(1).max(200);
const icon = z
  .string()
  .max(6500)
  .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/)
  .optional();

export const desktopActivitySchema = z.object({
  labels: z.object({
    needsYou: text,
    /** The way to every request, with their number. */
    all: text,
    working: text,
    open: text,
    notNow: text,
    close: text,
    showInNotch: text,
  }),
  waiting: z.number().int().min(0).max(9999),
  requests: z
    .array(z.object({ id, title: text, detail: text, from: text, icon }))
    .max(DESKTOP_ACTIVITY_REQUESTS),
  working: z.array(z.object({ id, name: text, detail: text, icon })).max(DESKTOP_ACTIVITY_JOBS),
});

export type DesktopActivity = z.infer<typeof desktopActivitySchema>;

/** What a click asks the page to open: `all`, `request:<id>` or `job:<id>`. */
export type DesktopActivityTarget = string;

export type DesktopActivityBridge = {
  set: (activity: DesktopActivity | null) => Promise<void>;
  onOpen: (listener: (target: DesktopActivityTarget) => void) => () => void;
  /** The screen is back from a lock or sleep: what it showed was dropped. */
  onRead: (listener: () => void) => () => void;
};
