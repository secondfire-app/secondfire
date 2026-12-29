import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-look"],
  });
  return () => observer.disconnect();
}

function readPainted(): string {
  const { theme, look } = document.documentElement.dataset;
  return `${theme} ${look}`;
}

/**
 * The theme and the look on screen. What takes a color from the stylesheet and keeps it, such as
 * the document of a page a bot built, takes it again when this changes.
 */
export function usePainted(): string {
  return useSyncExternalStore(subscribe, readPainted, readPainted);
}
