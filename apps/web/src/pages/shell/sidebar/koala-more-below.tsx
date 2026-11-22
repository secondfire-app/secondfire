/**
 * Koala fork, barra dell'owner (22/11/2026). On a phone the sidebar's list scrolls, and its
 * bottom fade erases the row that the edge cuts: with five agents in view, the owner's sixth
 * agent, the group «Tutto il team» and the teams looked missing. This key sits over the list's
 * bottom edge while rows are under it, says so, and brings the rest up with a tap.
 */
import { useLingui } from "@lingui/react/macro";
import { ChevronDown } from "lucide-react";
import type { RefObject } from "react";
import { useEffect, useState } from "react";
import "../koala-agent-role.css";

/** Rows hidden for less than this (about half a row) are not worth a key. */
export const KOALA_MORE_BELOW_MIN = 32;

const hiddenBelow = (list: HTMLElement) => list.scrollHeight - list.clientHeight - list.scrollTop;

export function KoalaMoreBelow({ list }: { list: RefObject<HTMLElement | null> }) {
  const { t } = useLingui();
  const [more, setMore] = useState(false);
  useEffect(() => {
    const node = list.current;
    if (!node) return;
    const measure = () => setMore(hiddenBelow(node) > KOALA_MORE_BELOW_MIN);
    measure();
    node.addEventListener("scroll", measure, { passive: true });
    // Sections open, close and load after the list is drawn: its height and its rows change.
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resized?.observe(node);
    const changed = typeof MutationObserver === "undefined" ? null : new MutationObserver(measure);
    changed?.observe(node, { childList: true, subtree: true });
    return () => {
      node.removeEventListener("scroll", measure);
      resized?.disconnect();
      changed?.disconnect();
    };
  }, [list]);
  if (!more) return null;
  return (
    <div data-koala-more-below-slot="">
      <button
        type="button"
        data-koala-more-below=""
        onClick={() => {
          const node = list.current;
          node?.scrollBy({ top: Math.round(node.clientHeight * 0.8), behavior: "smooth" });
        }}
      >
        <ChevronDown aria-hidden="true" />
        {t`More below`}
      </button>
    </div>
  );
}
