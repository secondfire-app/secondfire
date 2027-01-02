/**
 * What takes the screen away from the person. Each ends with its own event, but for a cover the
 * system tells of, or cannot rule out, which is asked of it until it is gone.
 */
type Absence = "locked" | "asleep" | "elsewhere" | "covered";

/** What the system answers when asked for the screen. */
export type ScreenAnswer = "free" | "locked" | "unknown";

type Held<Report> = {
  round: number | null;
  report: Report | null;
  /** The page is on its way out: its document until another one arrives or fails to, or its account. */
  leaving: "document" | "account" | null;
};

const LOOK_AGAIN_MS = 1000;
/** A press this soon after the screen went may have been made before. */
const LATE_PRESS_MS = 2000;

/**
 * The one place that decides whether anything of the person's may show outside the app's windows,
 * on two levels.
 *
 * The shutter is the Mac's: a locked or sleeping screen, or another user, closes everything for
 * every window. A page that does not report, as in the current look, shows again what it had.
 * No event opens it by itself: a Mac can wake under its lock. The system has to say that the
 * screen is free. Where it cannot tell, an unlock heard since the screen went is enough, and so is
 * a press in one of the app's windows, which no one can make behind a lock. Without that last one
 * an unlock that never came would keep everything empty for good.
 *
 * Under it, a page is held from the first time it begins to report, and shows only its last
 * report, whole or not at all. Every closing voids its round, so what was asked before is refused
 * whenever it arrives. Only a report with the round given by the last `begin` opens it again, and
 * the page asks the server only once it has that round. The menu bar follows the owner, the page
 * in the app's own window: when it changes, the held pages all begin again.
 *
 * `view` changes with every closing the owner goes through, so a click made before one is told.
 */
export function createActivityGuard<Page extends object, Report extends { round: number }>({
  screen,
  filled,
  changed,
  readAgain,
}: {
  /** What the system says of the screen now. */
  screen: () => ScreenAnswer;
  /** What a held page has to show changed: to a report, or to nothing. */
  filled: (page: Page, report: Report | null) => void;
  /**
   * What the owner or the Mac shows has to be drawn again, and with `closed` what is open has to
   * close first. A page behind only changes the numbers, which `filled` tells.
   */
  changed: (closed: boolean) => void;
  /** Asks the page to begin again. */
  readAgain: (page: Page) => void;
}) {
  const pages = new Map<Page, Held<Report>>();
  const away = new Set<Absence>();
  let owner: Page | undefined;
  let rounds = 0;
  let view = 0;
  let looking: NodeJS.Timeout | undefined;
  /** Whether an unlock was heard since the screen last went, and when that was. */
  let unlocked = false;
  let wentAt = 0;

  function close(page: Page, round: number | null, leaving: Held<Report>["leaving"]) {
    pages.set(page, { round, report: null, leaving });
    if (page === owner) view++;
    filled(page, null);
  }

  /** Closes these pages and, where nothing keeps them closed, lets them begin again. */
  function restart(these: Iterable<Page>) {
    const closing = [...these];
    for (const page of closing) close(page, null, pages.get(page)?.leaving ?? null);
    if (away.size) return;
    for (const page of closing) if (!pages.get(page)?.leaving) readAgain(page);
  }

  function shut(why: Absence) {
    const open = !away.size;
    away.add(why);
    wentAt = performance.now();
    if (why === "covered") looking ??= setInterval(uncover, LOOK_AGAIN_MS);
    if (!open) return;
    view++;
    restart(pages.keys());
    changed(true);
  }

  /** What was read while the screen was away does not count either. */
  function open() {
    away.clear();
    clearInterval(looking);
    looking = undefined;
    view++;
    restart(pages.keys());
    changed(true);
  }

  function leave(why: Absence) {
    unlocked = false;
    shut(why);
  }

  function isFree() {
    const state = screen();
    return state === "free" || (state === "unknown" && unlocked);
  }

  const onlyCovered = () => [...away].every((why) => why === "covered");

  function comeBack(why: Absence) {
    away.delete(why);
    if (why === "locked") unlocked = true;
    if (!onlyCovered()) return;
    if (isFree()) return open();
    shut("covered");
    // The system may hear of the same unlock right after this.
    if (unlocked) setImmediate(uncover);
  }

  function uncover() {
    if (away.size && onlyCovered() && isFree()) open();
  }

  /** The person pressed something in one of the app's windows. */
  function pressed() {
    if (!away.size || performance.now() - wentAt < LATE_PRESS_MS) return;
    if (screen() !== "locked") open();
  }

  /** Whether the screen is there to show on, by what the system says at this moment. */
  function present() {
    if (away.size) uncover();
    else if (screen() === "locked") leave("covered");
    return !away.size;
  }

  const closeHeld = (page: Page, leaving: Held<Report>["leaving"], round: number | null = null) => {
    if (!pages.has(page)) return;
    close(page, round, leaving);
    if (page === owner) changed(true);
  };

  return {
    /** Closes the page and answers the only round it may report in, or -1 while it may not. */
    begin(page: Page) {
      const leaving = pages.get(page)?.leaving ?? null;
      const round = present() && !leaving ? ++rounds : null;
      close(page, round, leaving);
      if (page === owner) changed(true);
      return round ?? -1;
    },
    /** Opens the page with what it read in its round. Anything else is refused. */
    report(page: Page, report: Report) {
      if (!present()) return false;
      const held = pages.get(page);
      if (!held || held.round !== report.round) return false;
      held.report = report;
      filled(page, report);
      if (page === owner) changed(false);
      return true;
    },
    /** The page said something that cannot be read. It may still report in its round. */
    empty: (page: Page) =>
      closeHeld(page, pages.get(page)?.leaving ?? null, pages.get(page)?.round ?? null),
    /** Its document is about to be replaced: what it says from here on is of the one before. */
    departs(page: Page) {
      if (pages.get(page)?.leaving !== "account") closeHeld(page, "document");
    },
    /** The document stayed after all, so it may begin again. */
    stays(page: Page) {
      const held = pages.get(page);
      if (held?.leaving !== "document") return;
      held.leaving = null;
      restart([page]);
      if (page === owner) changed(true);
    },
    /** Another document is there, or none after a crash. Only that one can begin. */
    arrives: (page: Page) => closeHeld(page, null),
    /** Its account is being left, which only another document ends. */
    signsOut: (page: Page) => closeHeld(page, "account"),
    /** Who is signed in may have changed under the page. */
    signInChanged(page: Page) {
      if (!pages.has(page)) return;
      restart([page]);
      if (page === owner) changed(true);
    },
    /** The page is gone, or its account went back to the menu it had before. */
    release(page: Page) {
      pages.delete(page);
    },
    /** Another page is in the app's own window. */
    own(page: Page | undefined) {
      if (page === owner) return;
      owner = page;
      view++;
      restart(pages.keys());
      changed(true);
    },
    leave,
    comeBack,
    uncover,
    pressed,
    present,
    isShut: () => away.size > 0,
    holds: (page: Page) => pages.has(page),
    /** The owner's last report, if it may show. */
    shown: (page: Page) => (page === owner && pages.get(page)?.report) || null,
    /** Every report that may show, of any window. */
    reports: () => [...pages.values()].flatMap(({ report }) => report ?? []),
    view: () => view,
  };
}
