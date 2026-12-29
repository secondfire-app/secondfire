import "./scroll-edges.css";

/** Fade only the edge that has more content. The first and last lines remain reachable. */
export function watchScrollEdges(container: HTMLElement | null) {
  if (!container) return;
  const update = () => {
    const { scrollTop, scrollHeight, clientHeight } = container;
    container.toggleAttribute("data-look-above", scrollTop > 1);
    container.toggleAttribute("data-look-below", scrollHeight - clientHeight - scrollTop > 1);
  };
  const sizes = new ResizeObserver(update);
  const observe = () => {
    sizes.disconnect();
    sizes.observe(container);
    for (const child of container.children) sizes.observe(child);
    update();
  };
  const items = new MutationObserver(observe);
  items.observe(container, { childList: true });
  container.addEventListener("scroll", update, { passive: true });
  observe();
  return () => {
    items.disconnect();
    sizes.disconnect();
    container.removeEventListener("scroll", update);
  };
}
