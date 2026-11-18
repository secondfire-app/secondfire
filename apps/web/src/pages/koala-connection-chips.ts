import { useLayoutEffect, useRef, useState } from "react";

/** Room kept at the row's end for «Altro» and the gap before it. */
const MORE_WIDTH = 104;
const GAP = 8;
/** A chip never drawn yet is taken as this wide until it is measured. */
const UNMEASURED = 110;
/** Where the row stops scrolling and fits instead (koala-apple.css, Collegamenti). */
const WIDE = "(min-width: 768px)";

/**
 * Koala, second look (comparison, ritocco 17; sheet 57): on a wide screen the categories of
 * Collegamenti are one row of pills, the search at its right. The chips that do not fit go
 * into «Altro» instead of a second row. Each chip is measured when it is drawn (the first draw
 * shows them all) and the count is worked out again when the row changes width. A phone keeps
 * `max` chips in a row that scrolls.
 */
export function useKoalaChipCount(categories: readonly string[], max: number) {
  const rowRef = useRef<HTMLDivElement>(null);
  const widths = useRef(new Map<string, number>());
  const [count, setCount] = useState(max);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const measure = () => {
      // A phone keeps its scrolling row; a page without media queries or a measure does nothing.
      if (!window.matchMedia?.(WIDE).matches) {
        setCount(max);
        return;
      }
      for (const chip of row.querySelectorAll<HTMLElement>("[data-koala-chip]")) {
        if (chip.offsetWidth > 0)
          widths.current.set(chip.dataset.koalaChip ?? "", chip.offsetWidth);
      }
      const room = row.clientWidth;
      if (room <= 0) return;
      const shown = categories.slice(0, max);
      let used = widths.current.get("") ?? UNMEASURED;
      let fit = 0;
      for (const [index, name] of shown.entries()) {
        const width = widths.current.get(name) ?? UNMEASURED;
        // «Altro» is needed when anything is left after this chip.
        const more = categories.length > index + 1 ? GAP + MORE_WIDTH : 0;
        if (used + GAP + width + more > room) break;
        used += GAP + width;
        fit += 1;
      }
      setCount(fit);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [categories, max]);

  return { rowRef, count };
}
