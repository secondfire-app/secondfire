import { localize } from "../copy";

export const t = localize(document.documentElement.lang === "it" ? "it" : "en");
export const modal = document.querySelector<HTMLDialogElement>("#modal")!;
export const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

export function one<T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
) {
  return root.querySelector<T>(selector)!;
}

export function all(selector: string, root: ParentNode = document) {
  return Array.from(root.querySelectorAll<HTMLElement>(selector));
}

export function setFace(root: Element, agent: number) {
  one("use", root).setAttribute("href", `#av-${agent}`);
}

export function show(name: string) {
  const panel = document.getElementById(name);
  if (!(panel instanceof HTMLTemplateElement)) return;
  const content = one("#dialog-content");
  content.replaceChildren(panel.content.cloneNode(true));
  const title = one("h2", content);
  title.id = "modal-heading";
  title.tabIndex = -1;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  title.focus({ preventScroll: true });
}

let clearToast: number;
export function notify(message: string) {
  const toast = one("#toast");
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(clearToast);
  clearToast = window.setTimeout(() => toast.classList.remove("visible"), 2700);
}
