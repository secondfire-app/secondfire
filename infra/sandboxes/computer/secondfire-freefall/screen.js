// Executed in the page helper's isolated world. No input is sent to the OS,
// browser chrome, a form field or a second window.
function _screen(operation, spec) {
  const { site, screen, proposal, label } = spec;
  const { session, titles, gesture } = screen;
  const canvases = document.querySelectorAll("canvas");
  const canvas = canvases[0];
  const title = () => document.title;
  const safe = () =>
    window === top &&
    document.hasFocus() &&
    document.visibilityState === "visible" &&
    location.origin === site &&
    !location.username &&
    !location.password &&
    isSecureContext &&
    document.readyState === "complete" &&
    document.designMode === "off" &&
    titles.includes(title()) &&
    document.querySelectorAll("title").length === 1 &&
    !document.querySelector(
      "iframe,frame,object,embed,dialog[open],[role=dialog],form,input,textarea,select,[contenteditable]",
    ) &&
    canvases.length === 1 &&
    canvas.isConnected &&
    canvas.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    (document.activeElement === canvas || document.activeElement === document.body);
  if (!safe()) return null;
  const rect = canvas.getBoundingClientRect();
  if (
    rect.left < 0 ||
    rect.top < 0 ||
    rect.right > innerWidth ||
    rect.bottom > innerHeight ||
    rect.width < 32 ||
    rect.height < 32 ||
    document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) !== canvas ||
    visualViewport.scale !== 1
  )
    return null;
  const scale = Math.min(1, 1024 / Math.max(rect.width, rect.height));
  const width = Math.floor(rect.width * scale),
    height = Math.floor(rect.height * scale);
  const geometry = JSON.stringify([
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    canvas.width,
    canvas.height,
  ]);
  let state = globalThis.__secondfireScreen;
  if (operation === "login") {
    if (state) return null;
    const controller = new AbortController();
    const observer = new MutationObserver((records) => {
      if (records.length !== 1 || !titles.includes(title()) || !state.running) state.cancel();
      state.revision++;
    });
    state = {
      session,
      canvas,
      geometry,
      url: location.href,
      titles: JSON.stringify(titles),
      revision: 0,
      armed: performance.now(),
      expires: performance.now() + 600000,
      cancel() {
        this.session = null;
        controller.abort();
        observer.disconnect();
      },
    };
    globalThis.__secondfireScreen = state;
    observer.observe(document.querySelector("title"), {
      subtree: true,
      characterData: true,
      childList: true,
    });
    const titleNode = document.querySelector("title");
    const head = new MutationObserver((changes) => {
      for (const change of changes) {
        for (const removed of change.removedNodes) {
          if (removed.contains(titleNode) || removed.contains(canvas)) state.cancel();
        }
      }
    });
    head.observe(document.documentElement, { childList: true, subtree: true });
    controller.signal.addEventListener("abort", () => head.disconnect());
    for (const event of [
      "blur",
      "pagehide",
      "visibilitychange",
      "popstate",
      "hashchange",
      "pointermove",
      "pointerdown",
      "wheel",
      "keydown",
      "touchstart",
    ])
      window.addEventListener(
        event,
        (e) => {
          if (e.isTrusted) state.cancel();
        },
        { capture: true, signal: controller.signal },
      );
    window.navigation?.addEventListener("navigate", () => state.cancel(), {
      signal: controller.signal,
    });
    return true;
  }
  if (
    !state ||
    state.session !== session ||
    state.url !== location.href ||
    state.canvas !== canvas ||
    state.geometry !== geometry ||
    state.titles !== JSON.stringify(titles) ||
    performance.now() >= state.expires
  )
    return null;
  if (operation === "age") return Math.ceil(performance.now() - state.armed);
  if (operation === "preview") {
    if (state.pending || title() === label || !titles.includes(label)) return null;
    state.pending =
      crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
    state.label = label;
    state.armed = performance.now();
    return state.pending;
  }
  if (
    !proposal ||
    proposal.fingerprint !== state.pending ||
    label !== state.label ||
    !(Date.now() < proposal.expiresAt)
  )
    return null;
  if (!state.running) {
    if (gesture) return null;
    state.running = true;
    state.expires = Math.min(state.expires, performance.now() + screen.maxSeconds * 1000);
  }
  const done = () => {
    state.cancel();
    return { done: true };
  };
  if (title() === label) return done();
  const valid = () =>
    safe() &&
    state.session === session &&
    state.url === location.href &&
    state.revision === screen.revision &&
    Date.now() < proposal.expiresAt &&
    performance.now() < state.expires;
  if (!gesture) {
    const frame = document.createElement("canvas");
    frame.width = width;
    frame.height = height;
    frame.getContext("2d").drawImage(canvas, 0, 0, width, height);
    const jpeg = frame.toDataURL("image/jpeg", 0.7).split(",")[1];
    if (!jpeg || jpeg.length > 480000) return null;
    state.armed = performance.now();
    return { frames: [jpeg, String(state.revision)] };
  }
  if (!valid()) return null;
  const before = title();
  if (gesture.kind === "click") {
    const { x, y } = gesture;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= width || y < 0 || y >= height)
      return null;
    const clientX = Math.floor(rect.left + ((x + 0.5) * rect.width) / width);
    const clientY = Math.floor(rect.top + ((y + 0.5) * rect.height) / height);
    for (const type of ["mousedown", "mouseup", "click"]) {
      if (!valid() || title() !== before || document.elementFromPoint(clientX, clientY) !== canvas)
        return null;
      canvas.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          button: 0,
          buttons: type === "mousedown" ? 1 : 0,
        }),
      );
    }
  } else if (gesture.kind === "press") {
    const keys = new Map([
      ["left", "ArrowLeft"],
      ["right", "ArrowRight"],
      ["up", "ArrowUp"],
      ["down", "ArrowDown"],
      ["home", "Home"],
      ["end", "End"],
      ["pageup", "PageUp"],
      ["pagedown", "PageDown"],
      ["tab", "Tab"],
      ["esc", "Escape"],
    ]);
    const key = keys.get(gesture.key);
    if (!key || screen.forbiddenKeys.includes(gesture.key)) return null;
    for (const type of ["keydown", "keyup"]) {
      if (!valid()) return null;
      canvas.dispatchEvent(
        new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true }),
      );
    }
  } else return null;
  state.armed = performance.now();
  if (!valid()) return null;
  return title() === label ? done() : { done: false };
}
