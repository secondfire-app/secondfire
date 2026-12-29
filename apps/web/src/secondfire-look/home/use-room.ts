import { useLayoutEffect, useState } from "react";
import { watchScrollEdges } from "../scroll-edges";

/** What an element measures in the design's points, which grow with the person's text size. */
export type Room = { width: number; height: number };

/** Lets a page draw only the rows that fit whole, whatever the window and the text size. */
export function useRoom(scrollable = false): [(element: HTMLElement | null) => void, Room | null] {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => {
      const point =
        Number.parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;
      const width = Math.round(element.offsetWidth / point);
      const height = Math.round(element.offsetHeight / point);
      setRoom((last) =>
        last?.width === width && last.height === height ? last : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    const unwatch = scrollable && watchScrollEdges(element);
    return () => {
      observer.disconnect();
      if (unwatch) unwatch();
    };
  }, [element, scrollable]);
  return [setElement, room];
}
