// Executed in the page helper's isolated world. No input is sent to the OS,
// browser chrome, a form field or a second window.
async function _screen(operation, spec) {
  const { site, screen, proposal, label } = spec;
  const { session, titles, gesture, viewport, fingerprints } = screen;
  if (!viewport || !fingerprints) return null;
  const { x: left, y: topEdge, width: w, height: h, canvasWidth, canvasHeight } = viewport;
  const policy = JSON.stringify([
    titles,
    fingerprints,
    viewport,
    screen.maxSeconds,
    screen.forbiddenKeys,
  ]);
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
  const aligned = () => {
    const current = canvas.getBoundingClientRect();
    const css = getComputedStyle(canvas);
    for (let node = canvas; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (
        style.transform !== "none" ||
        style.rotate !== "none" ||
        style.scale !== "none" ||
        style.translate !== "none"
      )
        return false;
    }
    return (
      canvas.width === canvasWidth &&
      canvas.height === canvasHeight &&
      current.left === rect.left &&
      current.top === rect.top &&
      current.width === canvasWidth &&
      current.height === canvasHeight &&
      Number.isInteger(current.left) &&
      Number.isInteger(current.top) &&
      css.padding === "0px" &&
      css.borderWidth === "0px" &&
      css.objectFit === "fill" &&
      visualViewport.scale === 1
    );
  };
  if (!aligned() || left < 0 || topEdge < 0 || left + w > canvasWidth || topEdge + h > canvasHeight)
    return null;
  const scale = Math.min(1, 1024 / Math.max(w, h));
  const width = Math.floor(w * scale),
    height = Math.floor(h * scale);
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
      policy,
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
    state.policy !== policy ||
    performance.now() >= state.expires
  )
    return null;
  if (operation === "age") return Math.ceil(performance.now() - state.armed);
  // One reviewed native RGBA raster per title. Hash before sending even a crop.
  // Never keep a screenshot on the window between calls.
  const changed = () => {
    state.cancel();
    return operation === "execute" ? { changed: true } : null;
  };
  const raster = document.createElement("canvas");
  raster.width = canvasWidth;
  raster.height = canvasHeight;
  const ctx = raster.getContext("2d", { willReadFrequently: true });
  const read = () => {
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
    ctx.drawImage(canvas, 0, 0);
    return ctx.getImageData(0, 0, canvasWidth, canvasHeight);
  };
  const live = () =>
    safe() &&
    aligned() &&
    state.session === session &&
    state.url === location.href &&
    performance.now() < state.expires &&
    (!proposal || Date.now() < proposal.expiresAt);
  const review = async () => {
    const name = title();
    const pixels = read();
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", pixels.data));
    const digest = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return live() && title() === name && digest === fingerprints[titles.indexOf(name)]
      ? pixels
      : null;
  };
  const before = title();
  const revision = state.revision;
  // A gesture reuses the pixels "ready" reviewed, so nothing yields between the
  // supervisor's go and the event. Every pixel is compared again before each event.
  const prepared = state.ready;
  state.ready = null;
  const reference =
    operation === "execute" && gesture
      ? prepared?.revision === revision && prepared.title === before
        ? prepared.pixels
        : null
      : await review();
  if (!reference || state.revision !== revision || title() !== before) return changed();
  if (operation === "ready") {
    state.ready = { pixels: reference, revision, title: before };
    return true;
  }

  // Hashing yields to the page. Re-read synchronously in the dispatch task.
  // Check a 17 x 17 patch first, then every native pixel including the desktop.
  const matches = (x, y) => {
    if (!live() || state.revision !== revision || title() !== before) return false;
    const pixels = read().data;
    const same = (start, end) => {
      for (let i = start; i < end; i++) if (pixels[i] !== reference.data[i]) return false;
      return true;
    };
    for (let row = Math.max(0, y - 8); row < Math.min(canvasHeight, y + 9); row++) {
      const offset = row * canvasWidth;
      if (!same(4 * (offset + Math.max(0, x - 8)), 4 * (offset + Math.min(canvasWidth, x + 9))))
        return false;
    }
    return same(0, pixels.length);
  };
  const centerX = left + Math.floor(w / 2),
    centerY = topEdge + Math.floor(h / 2);
  if (operation === "preview") {
    if (!matches(centerX, centerY)) return changed();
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
  if (gesture && (state.observed !== revision || screen.revision !== revision)) return changed();
  if (!gesture) {
    if (!matches(centerX, centerY)) return changed();
    if (before === label) return done();
    const frame = document.createElement("canvas");
    frame.width = width;
    frame.height = height;
    // Crop before resizing so interpolation cannot sample another window.
    const crop = document.createElement("canvas");
    crop.width = w;
    crop.height = h;
    crop.getContext("2d").putImageData(reference, -left, -topEdge);
    frame.getContext("2d").drawImage(crop, 0, 0, width, height);
    const jpeg = frame.toDataURL("image/jpeg", 0.7).split(",")[1];
    if (!jpeg || jpeg.length > 480000) return null;
    state.armed = performance.now();
    state.observed = revision;
    return { frames: [jpeg, String(revision)] };
  }
  if (gesture.kind === "click") {
    const { x, y } = gesture;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= width || y < 0 || y >= height)
      return null;
    const nativeX = left + Math.floor(((x + 0.5) * w) / width);
    const nativeY = topEdge + Math.floor(((y + 0.5) * h) / height);
    if (nativeX < left || nativeX >= left + w || nativeY < topEdge || nativeY >= topEdge + h)
      return changed();
    const clientX = rect.left + nativeX;
    const clientY = rect.top + nativeY;
    for (const type of ["mousedown", "mouseup", "click"]) {
      if (document.elementFromPoint(clientX, clientY) !== canvas || !matches(nativeX, nativeY))
        return changed();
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
      if (!matches(centerX, centerY)) return changed();
      canvas.dispatchEvent(
        new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true }),
      );
    }
  } else return null;
  state.armed = performance.now();
  if (!live()) return changed();
  if (title() !== label) return { done: false };
  const destination = await review();
  if (!destination || title() !== label || !live()) return changed();
  const current = read().data;
  for (let i = 0; i < current.length; i++) if (current[i] !== destination.data[i]) return changed();
  return done();
}
