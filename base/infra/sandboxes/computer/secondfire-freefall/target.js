// Called only in the top frame's isolated world, shared by the browser and Electron hosts.
// The enrolled app marks a reversible disclosure. No selectors or script come from the agent.
function _recordTarget(operation, spec) {
  const { site, company, label } = spec;
  const one = (parent, selector) => {
    const matches = parent.querySelectorAll(selector);
    return matches.length === 1 ? matches[0] : null;
  };
  const visible = (element) =>
    element?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    element.getBoundingClientRect().width > 0 &&
    element.getBoundingClientRect().height > 0;
  const readable = (element) => {
    if (!visible(element)) return false;
    const box = element.getBoundingClientRect();
    return (
      box.left >= 0 &&
      box.right <= innerWidth &&
      box.top >= 0 &&
      box.bottom <= innerHeight &&
      document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === element
    );
  };
  if (
    window !== top ||
    location.origin !== site ||
    location.username ||
    location.password ||
    document.visibilityState !== "visible" ||
    !document.hasFocus() ||
    document.readyState !== "complete" ||
    document.querySelector(
      "iframe, frame, object, embed, input, textarea, [contenteditable], [role=dialog], dialog[open]",
    )
  )
    return null;

  const app = one(document, "main[data-secondfire-company]");
  const heading = app && one(app, "h1");
  if (
    app?.dataset.secondfireCompany !== company ||
    !readable(heading) ||
    heading.childElementCount ||
    heading.textContent !== company
  )
    return null;
  const choices = [
    ...app.querySelectorAll('button[type="button"][data-secondfire-document]'),
  ].filter((button) => button.textContent === label);
  if (choices.length !== 1) return null;
  const button = choices[0];
  const record = button.dataset.secondfireDocument;
  const id = button.getAttribute("aria-controls");
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,47}$/.test(record) ||
    !id ||
    !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(id) ||
    !visible(button) ||
    button.childElementCount ||
    button.form ||
    button.matches(":disabled, [aria-disabled=true], [aria-label], [aria-labelledby], [role]") ||
    button.closest("[hidden], [inert], [aria-hidden=true]")
  )
    return null;
  const panel = one(document, `#${id}`);
  if (!panel || !app.contains(panel) || panel.dataset.secondfireRecord !== record) return null;

  const previous = globalThis.__secondfireRecord;
  if (operation === "verify") {
    const title = one(panel, "h2");
    return Boolean(
      previous?.posted &&
        previous.button === button &&
        previous.panel === panel &&
        previous.record === record &&
        previous.url === location.href &&
        button.getAttribute("aria-expanded") === "true" &&
        visible(panel) &&
        readable(title) &&
        !title.childElementCount &&
        title.textContent === record,
    );
  }
  if (button.getAttribute("aria-expanded") !== "false" || !panel.hidden || visible(panel))
    return null;

  const rect = button.getBoundingClientRect();
  const x = Math.ceil(rect.left);
  const y = Math.ceil(rect.top);
  const width = Math.floor(rect.right) - x;
  const height = Math.floor(rect.bottom) - y;
  if (
    x < 0 ||
    y < 0 ||
    width < 8 ||
    height < 8 ||
    width > 1280 ||
    height > 256 ||
    x + width > innerWidth ||
    y + height > innerHeight ||
    visualViewport.scale !== 1 ||
    ![0.2, 0.5, 0.8].every((u) =>
      [0.2, 0.5, 0.8].every(
        (v) => document.elementFromPoint(x + width * u, y + height * v) === button,
      ),
    )
  )
    return null;
  const box = { x, y, width, height, scrollX, scrollY };
  const geometry = JSON.stringify(box);
  if (operation === "prepare") {
    previous?.cancel();
    const controller = new AbortController();
    const observer = new MutationObserver(() => state.cancel());
    const state = {
      token: crypto.randomUUID(),
      armed: null,
      url: location.href,
      record,
      button,
      panel,
      geometry,
      posted: false,
      active: true,
      cancel() {
        this.active = false;
        observer.disconnect();
        controller.abort();
        clearTimeout(timer);
      },
    };
    const timer = setTimeout(() => state.cancel(), 600_000);
    const options = { signal: controller.signal, capture: true };
    // Only the bundled desktop document has a local consent bar. It sits outside
    // the observed app. Never exempt a blur of the window itself.
    const panelControls = spec.localConsent === true ? document.querySelector("footer") : null;
    const invalidate = (event) => {
      if (
        event.isTrusted &&
        event.target instanceof Element &&
        panelControls?.contains(event.target)
      )
        return;
      state.cancel();
    };
    for (const event of [
      "blur",
      "pagehide",
      "visibilitychange",
      "popstate",
      "hashchange",
      "pointerdown",
    ]) {
      window.addEventListener(event, invalidate, options);
    }
    window.addEventListener("keydown", invalidate, options);
    observer.observe(app, {
      subtree: true,
      attributes: true,
      characterData: true,
      childList: true,
    });
    globalThis.__secondfireRecord = state;
    return { token: state.token, record, box };
  }
  if (
    !previous?.active ||
    previous.posted ||
    previous.url !== location.href ||
    previous.record !== record ||
    previous.panel !== panel ||
    previous.button !== button ||
    previous.geometry !== geometry
  )
    return null;
  if (operation === "arm" && previous.armed === null) {
    previous.armed = performance.now();
    return true;
  }
  if (operation === "age" && previous.armed !== null)
    return Math.ceil(performance.now() - previous.armed);
  if (operation === "inspect") return { token: previous.token, record, box };
  if (operation !== "press" || spec.token !== previous.token || Date.now() >= spec.expiresAt)
    return null;
  // Consume the target before dispatch, including on an exception or an inconclusive outcome.
  previous.cancel();
  previous.posted = true;
  button.click();
  return true;
}
