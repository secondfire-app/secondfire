const entrances = new Set([
  "look-in",
  "look-arrive",
  "look-list-in",
  "look-tiles-in",
  "look-rise",
  "look-menu-in",
  "look-dialog-in",
]);

/** The frame is mounted only in the new look. Include its menus and dialogs in portals. */
export function watchLookMotion() {
  const root = document.documentElement;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  // Only finish entrances. Ongoing work and the press itself keep their own timing.
  const finish = (event?: Event) => {
    if (root.dataset.lookMotion !== "on") return;
    if (event instanceof KeyboardEvent && !["Tab", "Enter", " "].includes(event.key)) return;
    for (const effect of document.getAnimations?.() ?? []) {
      if ("animationName" in effect && entrances.has(String(effect.animationName))) effect.finish();
    }
  };
  const sync = () => {
    const previous = root.dataset.lookMotion;
    root.dataset.lookMotion = reduced.matches ? "reduced" : document.hidden ? "hidden" : "on";
    // Returning to a tab must not replay the entrance of the page already open.
    if (previous && previous !== "on" && root.dataset.lookMotion === "on") finish();
  };
  sync();
  reduced.addEventListener("change", sync);
  document.addEventListener("visibilitychange", sync);
  document.addEventListener("pointerdown", finish, true);
  document.addEventListener("keydown", finish, true);
  return () => {
    reduced.removeEventListener("change", sync);
    document.removeEventListener("visibilitychange", sync);
    document.removeEventListener("pointerdown", finish, true);
    document.removeEventListener("keydown", finish, true);
    delete root.dataset.lookMotion;
  };
}
