/** What takes the screen away from the person. Each ends only with its own event. */
type Absence = "locked" | "asleep" | "elsewhere";

/**
 * The one place that decides whether anything of the person's may show outside the app's window:
 * the strip, the panel, the menu, its bots and every number.
 *
 * A page is held from the first time it begins to report. While held it shows only its last
 * report, whole or not at all. Every closing empties it and voids its round, so what was asked
 * before is refused whenever it arrives. Only a report that carries the round given by the last
 * `begin` opens it again, and the page asks the server only once it has that round.
 */
export function createActivityGuard<Page extends object, Report extends { round: number }>({
  covered,
  filled,
  readAgain,
}: {
  /** Whether the system says the screen is covered, for what no event tells. */
  covered: () => boolean;
  /** What the page shows changed: to a report, or to nothing. */
  filled: (page: Page, report: Report | null) => void;
  /** Asks the page to begin again. */
  readAgain: (page: Page) => void;
}) {
  const pages = new Map<Page, { round: number | null; report: Report | null }>();
  const away = new Set<Absence>();
  /** Pages closed because the screen was covered, when no event will tell that it no longer is. */
  const waiting = new Set<Page>();
  let rounds = 0;

  function close(page: Page, round: number | null = null) {
    waiting.delete(page);
    pages.set(page, { round, report: null });
    filled(page, null);
  }
  const closeAll = () => {
    for (const page of [...pages.keys()]) close(page);
  };

  /** Lets the pages closed under a covered screen begin again, once nothing covers it. */
  function uncover() {
    if (!waiting.size || away.size || covered()) return;
    const ready = [...waiting];
    waiting.clear();
    for (const page of ready) readAgain(page);
  }

  return {
    /** Closes the page and answers the only round it may report in. */
    begin(page: Page) {
      close(page, ++rounds);
      return rounds;
    },
    /** Opens the page with what it read in its round. Anything else is refused. */
    report(page: Page, report: Report) {
      uncover();
      const held = pages.get(page);
      if (!held || held.round !== report.round || away.size) return false;
      if (covered()) {
        close(page);
        waiting.add(page);
        return false;
      }
      held.report = report;
      filled(page, report);
      return true;
    },
    /** The page said something that cannot be read. It may still report in its round. */
    empty(page: Page) {
      const held = pages.get(page);
      if (held) close(page, held.round);
    },
    /** The page was loaded again or crashed. */
    close(page: Page) {
      if (pages.has(page)) close(page);
    },
    /** The page is gone, or its account went back to the menu it had before. */
    release(page: Page) {
      waiting.delete(page);
      pages.delete(page);
    },
    leave(why: Absence) {
      away.add(why);
      closeAll();
    },
    /** What was read while the screen was away does not count either. */
    comeBack(why: Absence) {
      away.delete(why);
      if (away.size) return;
      closeAll();
      for (const page of [...pages.keys()]) readAgain(page);
    },
    uncover,
    holds: (page: Page) => pages.has(page),
    shown: (page: Page) => pages.get(page)?.report ?? null,
  };
}
