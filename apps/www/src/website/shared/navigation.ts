const header = document.querySelector<HTMLElement>(".mast")!;
const compact = matchMedia("(max-width: 920px)");

/** The open menu. Header.astro opens and closes them, also before this script arrives. */
const openMenu = () => header.querySelector<HTMLButtonElement>('[data-menu][aria-expanded="true"]');

function closeMenu(returnFocus = false) {
  const trigger = openMenu();
  trigger?.click();
  if (returnFocus) trigger?.focus({ preventScroll: true });
}

document.addEventListener("click", (event) => {
  if (event.target instanceof Element && !event.target.closest("[data-menu]")) closeMenu();
});
document.addEventListener("focusin", (event) => {
  if (event.target instanceof Element && !header.contains(event.target)) closeMenu();
});
document.addEventListener("keydown", (event) => {
  const activeMenu = openMenu();
  if (!activeMenu) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeMenu(true);
    return;
  }
  if (event.key !== "Tab") return;
  const panel = document.getElementById(activeMenu.dataset.menu!)!;
  const links = Array.from(panel.querySelectorAll<HTMLElement>("button, a[href]"));
  if (document.activeElement === activeMenu) {
    event.preventDefault();
    links[event.shiftKey ? links.length - 1 : 0]?.focus();
  } else if (document.activeElement === links[event.shiftKey ? 0 : links.length - 1]) {
    event.preventDefault();
    activeMenu.focus({ preventScroll: true });
  }
});
compact.addEventListener("change", () => closeMenu());
header.addEventListener("focusin", () => header.classList.remove("lost"));

let last = 0;
window.addEventListener(
  "scroll",
  () => {
    const y = Math.max(0, window.scrollY);
    if (!openMenu() && !document.querySelector("dialog[open]")) {
      header.classList.toggle("scrolled", y > 86);
      if (y < 52 || y < last - 6) header.classList.remove("lost");
      else if (y >= 84 && y > last + 4 && !header.matches(":has(:focus-visible)"))
        header.classList.add("lost");
    }
    last = y;
  },
  { passive: true },
);

function keepSection() {
  for (const link of document.querySelectorAll<HTMLAnchorElement>("a.language")) {
    if (link.pathname !== location.pathname) link.hash = location.hash;
  }
}
keepSection();
window.addEventListener("hashchange", keepSection);
