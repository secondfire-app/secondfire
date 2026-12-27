// Top-frame isolated world. Never invoke a site's event handler, even on a reviewed link.
function _navigate(operation, spec) {
  const { site, company, navigation, expiresAt } = spec;
  const { session, sections, index } = navigation;
  const one = (parent, selector) => {
    const matches = parent?.querySelectorAll(selector);
    return matches?.length === 1 ? matches[0] : null;
  };
  const rect = (element) => {
    if (!element?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const x = Math.ceil(left);
    const y = Math.ceil(top);
    const width = Math.floor(right) - x;
    const height = Math.floor(bottom) - y;
    if (
      x < 0 ||
      y < 0 ||
      right > innerWidth ||
      bottom > innerHeight ||
      width < 8 ||
      height < 8 ||
      width > 1280 ||
      height > 256 ||
      ![0.2, 0.5, 0.8].every((u) =>
        [0.2, 0.5, 0.8].every(
          (v) => document.elementFromPoint(x + width * u, y + height * v) === element,
        ),
      )
    )
      return;
    return { x, y, width, height };
  };
  if (
    window !== top ||
    location.origin !== site ||
    location.href !== site + (navigation.path ?? "/") ||
    location.username ||
    location.password ||
    document.visibilityState !== "visible" ||
    !document.hasFocus() ||
    document.readyState !== "complete" ||
    visualViewport.scale !== 1 ||
    document.designMode !== "off" ||
    document.querySelector(
      "iframe,frame,object,embed,dialog[open],[role=dialog],form,input,textarea,[contenteditable],base",
    )
  )
    return null;
  const app = one(document, "main[data-secondfire-company]");
  const title = one(app, "h1");
  const nav = one(app, "nav");
  if (
    app?.dataset.secondfireCompany !== company ||
    !rect(title) ||
    title.childElementCount ||
    title.textContent !== company ||
    !nav
  )
    return null;
  const boxes = [];
  const destinations = [];
  for (const { id, label } of sections) {
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(id)) return null;
    const link = one(nav, `a[href="#${id}"]`);
    const section = one(document, `#${id}`);
    const heading = one(section, "h2");
    const box = rect(link);
    if (
      !box ||
      link.childElementCount ||
      link.textContent !== label ||
      link.closest("[hidden],[inert],[aria-hidden=true],[aria-disabled=true],button") ||
      [...link.attributes].some(({ name }) => !["href", "class", "id", "role"].includes(name)) ||
      ![null, "link", "tab", "menuitem"].includes(link.getAttribute("role")) ||
      section?.tagName !== "SECTION" ||
      !app.contains(section) ||
      !heading ||
      heading.childElementCount ||
      heading.textContent !== label
    )
      return null;
    boxes.push(box);
    destinations.push(heading);
  }
  let state = globalThis.__secondfireNavigation;
  const geometry = JSON.stringify([sections, boxes]);
  if (operation === "start") {
    state?.cancel();
    const controller = new AbortController();
    const observer = new MutationObserver(() => state.cancel());
    const timer = setTimeout(() => state.cancel(), 600000);
    state = {
      session,
      geometry,
      url: location.href,
      scrollX,
      scrollY,
      armed: performance.now(),
      pending: null,
      cancel() {
        this.session = null;
        clearTimeout(timer);
        controller.abort();
        observer.disconnect();
      },
    };
    for (const event of [
      "blur",
      "pagehide",
      "visibilitychange",
      "popstate",
      "hashchange",
      "pointerdown",
      "pointermove",
      "keydown",
      "wheel",
      "touchstart",
    ])
      window.addEventListener(event, () => state.cancel(), {
        capture: true,
        signal: controller.signal,
      });
    window.navigation?.addEventListener("navigate", () => state.cancel(), {
      signal: controller.signal,
    });
    observer.observe(document, {
      subtree: true,
      attributes: true,
      characterData: true,
      childList: true,
    });
    globalThis.__secondfireNavigation = state;
  }
  if (
    !state ||
    state.session !== session ||
    state.url !== location.href ||
    state.scrollX !== scrollX ||
    state.scrollY !== scrollY ||
    state.geometry !== geometry
  )
    return null;
  if (operation === "age") return Math.ceil(performance.now() - state.armed);
  if (operation === "arm") {
    state.armed = performance.now();
    return true;
  }
  if (operation === "prepare") {
    if (state.pending || !destinations[index]) return null;
    state.pending = { index, token: crypto.randomUUID() };
  }
  if (operation === "press") {
    const pending = state.pending;
    if (
      !pending ||
      pending.index !== index ||
      pending.token !== spec.token ||
      !(Date.now() < expiresAt)
    )
      return null;
    state.pending = null;
    destinations[index].scrollIntoView({ behavior: "instant", block: "center" });
    state.scrollX = scrollX;
    state.scrollY = scrollY;
    return Boolean(rect(destinations[index]));
  }
  return { boxes, pending: state.pending, scrollX, scrollY };
}
