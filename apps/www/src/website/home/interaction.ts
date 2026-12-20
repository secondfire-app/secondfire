import {
  currentTask,
  selectModel,
  selectSlide,
  selectSource,
  sourceTask,
  updateStatus,
} from "./presentation";
import { decide, openCase, resetQueue, search } from "./queue";
import { modal, notify, one, show, t } from "./view";

function about(name: string) {
  switch (name) {
    case "search":
      return search();
    case "reset":
      resetQueue();
      selectSource(2, false);
      selectModel(0);
      selectSlide(0);
      modal.close();
      notify(t("Demo ripristinata. Sei pratiche da decidere.", "Demo reset. Six cases to review."));
      return;
    case "handoff":
      modal.close();
      notify(t("Ada ha ripreso il controllo nella demo.", "Ada is back in control in the demo."));
      return;
    default:
      show(name);
  }
}

function handle(element: HTMLElement) {
  const d = element.dataset;
  if (d.about) return about(d.about);
  if ("dismiss" in d) return modal.close();
  if ("live" in d) {
    const next = currentTask();
    return next === undefined ? search() : openCase(next);
  }
  if (d.choice || d.ok || d.undo) {
    if (d.undo) decide(Number(d.undo));
    else decide(Number(d.id ?? d.ok), Number(d.choice ?? 0));
    updateStatus();
    return;
  }
  if (d.case) return openCase(Number(d.case));
  if (d.source) {
    const index = Number(d.source);
    return element.classList.contains("fact") ? openCase(sourceTask(index)) : selectSource(index);
  }
  if (d.actor) return selectSource([2, 3, 5][Number(d.actor)]);
  if (d.showSource) {
    selectSource(Number(d.showSource));
    modal.close();
    one("#memoria").scrollIntoView();
    return;
  }
  if (d.model) return selectModel(Number(d.model));
  if (d.news) return show(`news-${d.news}`);
  if (d.tool) return show(`tool-${d.tool}`);
}

document.addEventListener("click", (event) => {
  if (
    !(event.target instanceof Element) ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  )
    return;
  if (event.target === modal) {
    const rect = modal.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      modal.close();
    return;
  }
  const element = event.target.closest<HTMLElement>("button,a");
  if (!element) return;
  if (element instanceof HTMLAnchorElement) {
    if (!element.dataset.tool && !element.dataset.about) {
      if (modal.open) modal.close();
      if (element.getAttribute("href") === "#demo") {
        one(".pan").scrollLeft = one(".desk").scrollTop = 0;
      }
      return;
    }
    event.preventDefault();
  }
  handle(element);
});
document.addEventListener("keydown", (event) => {
  if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey) && !modal.open) {
    event.preventDefault();
    search();
  }
});
one(".picker").addEventListener("submit", (event) => {
  event.preventDefault();
  openCase(Number(one<HTMLSelectElement>(".picker select").value));
});
modal.addEventListener("close", () => {
  if (!modal.open) one("#dialog-content").replaceChildren();
});
const requested = new URLSearchParams(location.search).get("case");
if (requested !== null && /^\d+$/.test(requested)) openCase(Number(requested));

// Keep bookmarks to the earlier walkthrough and annual estimate working.
function followBookmark() {
  const section = location.hash;
  const guide = [
    "#watch",
    "#try",
    "#invoices",
    "#orders",
    "#quotes",
    "#customer",
    "#story",
    "#control",
  ];
  if (section === "#savings" || guide.includes(section)) {
    const link = one<HTMLAnchorElement>(
      section === "#savings" ? "a[data-pricing]" : "a[data-guide]",
    );
    location.replace(link.href + section);
  }
}
followBookmark();
window.addEventListener("hashchange", followBookmark);
