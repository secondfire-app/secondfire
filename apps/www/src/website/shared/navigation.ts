const header = document.querySelector<HTMLElement>(".mast")!;
const compact = matchMedia("(max-width: 920px)");
let activeMenu: HTMLButtonElement | undefined;

function closeMenu(returnFocus = false) {
  if (!activeMenu) return;
  document.getElementById(activeMenu.dataset.menu!)!.hidden = true;
  activeMenu.setAttribute("aria-expanded", "false");
  if (returnFocus) activeMenu.focus({ preventScroll: true });
  activeMenu = undefined;
  document.body.classList.remove("menu-on", "mobile-on");
}

for (const trigger of header.querySelectorAll<HTMLButtonElement>("[data-menu]")) {
  trigger.addEventListener("click", () => {
    if (trigger === activeMenu) return closeMenu(true);
    closeMenu();
    activeMenu = trigger;
    const id = trigger.dataset.menu!;
    document.getElementById(id)!.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    document.body.classList.add("menu-on");
    document.body.classList.toggle("mobile-on", id === "mobile-menu");
    header.classList.remove("lost");
  });
}

document.addEventListener("click", (event) => {
  if (event.target instanceof Element && !event.target.closest("[data-menu]")) closeMenu();
});
document.addEventListener("focusin", (event) => {
  if (event.target instanceof Element && !header.contains(event.target)) closeMenu();
});
document.addEventListener("keydown", (event) => {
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
    if (!activeMenu && !document.querySelector("dialog[open]")) {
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
