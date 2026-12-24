// biome-ignore-all lint/performance/useDomNodeTextContent: only the text a person can see counts.
// Runs in the page helper's isolated world: the page can neither see nor change it. It reads what
// a gesture would really land on, covers secret fields before a picture leaves the computer, and
// turns away a gesture that reaches anything else. It judges nothing: the server does.
async function _pilot(operation, spec) {
  globalThis.__secondfirePilot ??= {
    ids: new WeakMap(),
    secrets: new WeakSet(),
    closed: new WeakSet(),
    guarded: new WeakSet(),
    views: new Map(),
    // A new page starts a new count: a picture of the page before must never pass for one of this.
    page: Array.from(crypto.getRandomValues(new Uint32Array(2)), (n) => n.toString(36)).join(""),
    next: 1,
    expect: null,
    touched: 0,
  };
  const state = globalThis.__secondfirePilot;
  const MAX_VIEWS = 160;
  const MAX_ELEMENTS = 40000;
  const id = (node) => {
    if (!node) return 0;
    if (!state.ids.has(node)) state.ids.set(node, state.next++);
    return state.ids.get(node);
  };
  const tidy = (text) =>
    String(text ?? "")
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  // Elements can come from another same-origin frame, whose classes are not this window's.
  const is = (node, ...tags) => tags.includes(node?.localName);
  // Read past the page's own names: a field called "parentElement" would answer for its form.
  const up = Object.getOwnPropertyDescriptor(Node.prototype, "parentElement").get;
  const top = Node.prototype.getRootNode;
  const parent = (node) => up.call(node) ?? top.call(node).host ?? null;
  const box = (node, at) => {
    const r = node.getBoundingClientRect();
    return [r.left + at.x, r.top + at.y, r.width, r.height].map((n) => Math.round(n));
  };

  // A frame is read only from the same site and drawn without a transform: anywhere else neither
  // its fields nor the place of a point in it are known.
  const inside = (frame) => {
    if (!is(frame, "iframe", "frame")) return null;
    let doc;
    try {
      doc = frame.contentDocument;
    } catch {
      return null;
    }
    const r = frame.getBoundingClientRect();
    if (
      !doc?.documentElement ||
      Math.abs(r.width - frame.offsetWidth) > 1 ||
      Math.abs(r.height - frame.offsetHeight) > 1
    )
      return null;
    const css = getComputedStyle(frame);
    return {
      doc,
      x: r.left + frame.clientLeft + Number.parseFloat(css.paddingLeft),
      y: r.top + frame.clientTop + Number.parseFloat(css.paddingTop),
    };
  };
  const EMBEDDED = ["iframe", "frame", "object", "embed", "fencedframe", "portal"];
  const closed = (node) =>
    EMBEDDED.includes(node.localName) ? !inside(node) : state.closed.has(node);

  const naming = (node) => {
    const root = node.getRootNode();
    const named = (node.getAttribute("aria-labelledby") ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .map((key) => root.getElementById?.(key)?.textContent);
    return [
      ...Array.from(node.labels ?? [], (label) => label.textContent),
      ...named,
      node.getAttribute("aria-label"),
      node.getAttribute("placeholder"),
      node.getAttribute("title"),
    ]
      .map(tidy)
      .filter(Boolean);
  };
  const SECRET =
    /pass(?:word|wort|code|phrase|wd)|\bpwd\b|\bpsw\b|\bpin\b|\botp\b|\btoken\b|one[\s_-]?time|parola (?:chiave|d.ordine)|codice (?:di )?(?:sicurezza|verifica|segreto|accesso|conferma)|(?:security|verification|secret|access) code|recovery (?:code|phrase)|seed phrase/i;
  const CARD =
    /\bcvv2?\b|\bcvc2?\b|\bcsc\b|\bcvn\b|\bpan\b|cc[\s_-]?(?:num|number|exp|csc|cvc|cvv)|card[\s_-]*(?:number|no\b|num\b|holder|expir)|(?:credit|debit)[\s_-]*card|carta di (?:credito|debito)|(?:numero|scadenza|intestatario|titolare)(?: \w+)? carta|carta prepagata|\bmm\s*\/\s*(?:yy|aa)/i;
  const FIELD =
    "input:not([type=button]):not([type=submit]):not([type=reset]):not([type=image]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color]):not([type=hidden]), textarea";
  const editable = (node) => Boolean(node?.matches?.(FIELD)) || node?.isContentEditable === true;
  /** Why the content of a field must never be read, shown or typed by the bot. */
  const secret = (node) => {
    if (!editable(node)) return null;
    // A "show password" button turns the field into an ordinary one.
    if (node.type === "password") state.secrets.add(node);
    if (state.secrets.has(node)) return "password";
    const auto = (node.getAttribute("autocomplete") ?? "").toLowerCase();
    if (/password|one-time-code/.test(auto)) return "password";
    if (/(?:^|\s)cc-/.test(auto)) return "card";
    const names = [node.name, node.id, ...naming(node)].join(" ").replace(/[_-]/g, " ");
    if (CARD.test(names)) return "card";
    return SECRET.test(names) ? "password" : null;
  };

  /** Every element of the page, its open shadow trees and its readable frames, with their place. */
  const everything = () => {
    const found = [];
    const walk = (root, at) => {
      for (const node of root.querySelectorAll("*")) {
        if (found.length >= MAX_ELEMENTS) throw new Error("Page too large");
        found.push({ node, at });
        if (node.shadowRoot) walk(node.shadowRoot, at);
        const frame = EMBEDDED.includes(node.localName) && inside(node);
        if (frame) walk(frame.doc, { x: at.x + frame.x, y: at.y + frame.y });
      }
    };
    walk(document, { x: 0, y: 0 });
    return found;
  };
  // What no picture may show: secret fields, and anything the helper cannot read into.
  const covers = () => {
    const boxes = [];
    const fields = [];
    for (const { node, at } of everything()) {
      if (!secret(node) && !closed(node)) continue;
      const [x, y, w, h] = box(node, at);
      if (w > 0 && h > 0 && x < innerWidth && y < innerHeight && x + w > 0 && y + h > 0)
        (closed(node) ? boxes : fields).push([x, y, w, h]);
    }
    return {
      boxes: [...fields, ...boxes],
      fields,
      view: [innerWidth, innerHeight, Math.round(scrollX), Math.round(scrollY)],
      zoom: visualViewport.scale,
    };
  };

  /** The deepest element under a point of the viewport, frames and shadow trees included. */
  const hit = (x, y) => {
    let root = document;
    let at = { x: 0, y: 0 };
    for (let depth = 0; depth < 32; depth++) {
      const node = root.elementFromPoint(x - at.x, y - at.y);
      if (!node) return null;
      if (closed(node)) return { node, at, closed: true };
      const frame = EMBEDDED.includes(node.localName) && inside(node);
      if (frame) {
        root = frame.doc;
        at = { x: at.x + frame.x, y: at.y + frame.y };
        continue;
      }
      const inner = node.shadowRoot?.elementFromPoint(x - at.x, y - at.y);
      if (inner && inner !== node) {
        root = node.shadowRoot;
        continue;
      }
      return { node, at };
    }
    return null;
  };
  /** The element that has the keyboard, followed the same way. */
  const focused = () => {
    let node = document.activeElement;
    let at = { x: 0, y: 0 };
    for (let depth = 0; node && depth < 32; depth++) {
      if (closed(node)) return { node, at, closed: true };
      const frame = EMBEDDED.includes(node.localName) && inside(node);
      const inner = frame ? frame.doc.activeElement : node.shadowRoot?.activeElement;
      if (!inner) return { node, at };
      if (frame) at = { x: at.x + frame.x, y: at.y + frame.y };
      node = inner;
    }
    return node ? { node, at } : null;
  };

  const ROLES = [
    "button",
    "link",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "option",
    "tab",
    "checkbox",
    "radio",
    "switch",
    "treeitem",
    "combobox",
    "slider",
    "spinbutton",
  ];
  const control = (node) =>
    is(node, "a", "area", "button", "input", "select", "textarea", "summary", "option") ||
    node.isContentEditable ||
    ROLES.includes(node.getAttribute("role")) ||
    node.hasAttribute("onclick");
  const pointer = (node) =>
    getComputedStyle(node).cursor === "pointer" &&
    (!parent(node) || getComputedStyle(parent(node)).cursor !== "pointer");
  const DRAWN = ["canvas", "svg", "img", "picture", "video", "map", "area", "model"];
  /** Every control a press on this element reaches, from the inside out. */
  const reached = (node) => {
    const found = [];
    let drawn = false;
    for (let at = node; at; at = parent(at)) {
      if (DRAWN.includes(at.localName)) drawn = true;
      if (is(at, "label") && at.control && !found.includes(at.control)) found.push(at.control);
      else if (control(at) && !found.includes(at)) found.push(at);
      else if (!found.length && pointer(at) && !is(at, "html", "body", "label")) found.push(at);
    }
    return { found, drawn };
  };

  // The words on an input button are its value.
  const pressed = (node) => is(node, "input") && !node.matches(FIELD);
  const shown = (node) =>
    tidy(pressed(node) ? node.value : (node.innerText ?? node.textContent)).slice(0, 400);
  const wordsOf = (node) => {
    const pictures = Array.from(node.querySelectorAll?.("img[alt],svg title") ?? [], (el) =>
      el.localName === "title" ? el.textContent : el.getAttribute("alt"),
    );
    const own = pressed(node) ? [node.alt] : [];
    return [...new Set([...own, ...naming(node), ...pictures].map(tidy).filter(Boolean))]
      .map((word) => word.slice(0, 400))
      .slice(0, 12);
  };
  const submitter = (node) =>
    (is(node, "button") && node.type === "submit") ||
    (is(node, "input") && ["submit", "image"].includes(node.type));
  const linkOf = (node) => {
    if (!is(node, "a", "area") || !node.hasAttribute("href")) return null;
    const url = URL.parse(node.href);
    if (!url || !["http:", "https:"].includes(url.protocol)) return { to: "script" };
    if (node.hasAttribute("download")) return { to: "download" };
    // Common ways to make a link send something, or ask first, instead of only opening a page.
    const extra =
      /^(?:onclick|ping|data-(?:turbo-)?(?:method|confirm|remote|stream)|hx-.+|formaction)$/;
    if (node.getAttributeNames().some((name) => extra.test(name))) return { to: "script" };
    if (url.origin !== location.origin) return { to: "site", site: url.host.slice(0, 200) };
    const here = new URL(location.href);
    if (url.pathname === here.pathname && url.search === here.search)
      // "#" is how pages mark a link that only runs a script.
      return url.hash.length > 1 ? { to: "section" } : { to: "script" };
    return { to: "page", path: (url.pathname + url.search).slice(0, 2000) };
  };
  const roleOf = (node) => {
    if (editable(node)) return "field";
    if (is(node, "select")) return "select";
    if (is(node, "input"))
      return (
        { checkbox: "checkbox", radio: "radio", file: "file", range: "slider" }[node.type] ??
        (submitter(node) || ["button", "reset"].includes(node.type) ? "button" : "other")
      );
    const role = node.getAttribute("role");
    if (ROLES.includes(role)) return role;
    if (is(node, "a", "area")) return "link";
    if (is(node, "button", "summary")) return "button";
    return "other";
  };

  /** What a press, or a key, on this place would act on. */
  const factsOf = (place, keys) => {
    if (!place) return { facts: { role: "none", words: [], text: "" }, node: null };
    if (place.closed)
      return {
        facts: { role: "frame", words: [], text: "" },
        node: place.node,
        box: box(place.node, place.at),
      };
    const page = is(place.node, "body", "html");
    const { found, drawn } = reached(place.node);
    const node = keys ? place.node : (found[0] ?? place.node);
    const role = page ? "page" : is(node, "canvas") ? "drawn" : roleOf(node);
    const text = page ? "" : shown(node);
    const words = page ? [] : wordsOf(node);
    const form = node.form ?? node.closest?.("form") ?? null;
    const facts = { role, text, words };
    if (!found.length && drawn) facts.role = "drawn";
    else if (!found.length && !keys && !page) facts.role = "none";
    const outer = found.slice(found.indexOf(node) + 1);
    // An outer control that says something else would hear the same press.
    if (!page && outer.some((other) => shown(other) !== text)) facts.nested = true;
    // What someone wrote in a field is not its name, and may be private.
    if (role === "field" || role === "select") facts.text = "";
    if (role === "field") {
      facts.editable = !node.readOnly && !node.disabled;
      facts.lines = is(node, "textarea") || node.isContentEditable;
      facts.input = is(node, "input") ? node.type : node.localName;
    }
    const why = secret(node);
    if (why) facts.secret = why;
    if (submitter(node) && form) facts.submits = true;
    if (is(node, "button", "input") && node.type === "reset") facts.resets = true;
    if (form && Array.from(form.elements).some(submitter)) facts.deferred = true;
    if (node.matches?.(":disabled,[aria-disabled=true]")) facts.disabled = true;
    const link = linkOf(node.closest?.("a[href],area[href]") ?? node);
    if (link) facts.link = link;
    const popup = node.getAttribute?.("aria-haspopup");
    if (
      role === "tab" ||
      is(node, "summary") ||
      (popup && popup !== "false") ||
      node.hasAttribute?.("aria-expanded")
    )
      facts.shows = true;
    return { facts, node, box: page ? [0, 0, innerWidth, innerHeight] : box(node, place.at) };
  };

  const place = (gesture) =>
    gesture.kind === "click" || gesture.kind === "scroll" ? hit(gesture.x, gesture.y) : focused();
  const read = (gesture) => {
    const keys = gesture.kind === "press" || gesture.kind === "type";
    const at = place(gesture);
    const seen = factsOf(at, keys);
    return { ...seen, at };
  };

  const AX = {
    button: "AXButton",
    link: "AXLink",
    menuitem: "AXMenuItem",
    menuitemcheckbox: "AXMenuItem",
    menuitemradio: "AXMenuItem",
    option: "AXMenuItem",
    treeitem: "AXCell",
    tab: "AXTab",
    checkbox: "AXCheckBox",
    switch: "AXCheckBox",
    radio: "AXRadioButton",
    combobox: "AXComboBox",
    select: "AXPopUpButton",
    slider: "AXSlider",
    spinbutton: "AXIncrementor",
  };
  /** The controls in view, by role and name, so Freefall's own safety knows what a line lands on. */
  const elements = (scale) => {
    const found = [];
    const focus = focused()?.node;
    let active;
    for (const { node, at } of everything()) {
      if (found.length >= 150) break;
      if (!control(node) || is(node, "option", "area")) continue;
      const [x, y, w, h] = box(node, at);
      const cx = x + Math.floor(w / 2);
      const cy = y + Math.floor(h / 2);
      if (w < 2 || h < 2 || cx < 0 || cy < 0 || cx >= innerWidth || cy >= innerHeight) continue;
      // Only what a press there would reach: never a control behind another one.
      const top = hit(cx, cy)?.node;
      if (!top || !reached(top).found.includes(node)) continue;
      const hidden = secret(node);
      const role = roleOf(node);
      const field = is(node, "textarea") || node.isContentEditable ? "AXTextArea" : "AXTextField";
      const [title, label] = [...new Set([role === "field" ? "" : shown(node), ...wordsOf(node)])]
        .filter(Boolean)
        .map((word) => word.slice(0, 120));
      const entry = {
        n: found.length + 1,
        role: hidden === "password" ? "AXSecureTextField" : role === "field" ? field : AX[role],
        title: title ?? "",
        ...(label && { label }),
        x: Math.floor(x * scale),
        y: Math.floor(y * scale),
        w: Math.max(1, Math.floor(w * scale)),
        h: Math.max(1, Math.floor(h * scale)),
        ...(node.matches(":disabled,[aria-disabled=true]") && { enabled: false }),
      };
      if (!entry.role) continue;
      if (node === focus) active = entry.n;
      found.push(entry);
    }
    return { elements: found, ...(active && { focus: active }) };
  };

  const picture = async ({ data, boxes }) => {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
    // One pixel per page unit, whatever the zoom, so that a point means the same everywhere.
    const canvas = new OffscreenCanvas(innerWidth, innerHeight);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, innerWidth, innerHeight);
    ctx.fillStyle = "#808080";
    for (const [x, y, w, h] of boxes) ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
    bitmap.close();
    return { canvas, ctx };
  };
  const base64 = async (canvas, options) => {
    const bytes = new Uint8Array(await (await canvas.convertToBlob(options)).arrayBuffer());
    let text = "";
    for (let i = 0; i < bytes.length; i += 8192)
      text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(text);
  };
  const shrink = (canvas, edge) => {
    const scale = Math.min(1, edge / Math.max(canvas.width, canvas.height));
    if (scale === 1) return canvas;
    const small = new OffscreenCanvas(
      Math.max(1, Math.floor(canvas.width * scale)),
      Math.max(1, Math.floor(canvas.height * scale)),
    );
    small.getContext("2d").drawImage(canvas, 0, 0, small.width, small.height);
    return small;
  };

  // ------------------------------------------------------------------------------ operations
  if (operation === "closed") return void state.closed.add(spec);
  if (operation === "covers") return covers();

  // A picture is used only if nothing it must hide moved while it was taken.
  if (operation === "view" || operation === "crop") {
    const now = covers();
    if (JSON.stringify(now) !== JSON.stringify(spec.covers)) return null;
    if (operation === "crop") {
      // The bot's own caret blinks: what the fields hold is compared as text instead. What the
      // helper cannot read into is compared as it looks: this picture never leaves the computer.
      const fields = everything()
        .filter(({ node }) => editable(node))
        .map(({ node, at }) => box(node, at));
      const { canvas } = await picture({ data: spec.data, boxes: [...now.fields, ...fields] });
      const [x, y, w, h] = spec.box ?? [0, 0, canvas.width, canvas.height];
      const left = Math.max(0, x - 24);
      const top = Math.max(0, y - 24);
      const width = Math.min(canvas.width, x + w + 24) - left;
      const height = Math.min(canvas.height, y + h + 24) - top;
      if (width < 1 || height < 1) return null;
      const part = new OffscreenCanvas(width, height);
      part.getContext("2d").drawImage(canvas, -left, -top);
      return base64(part, { type: "image/png" });
    }
    let revision = [...state.views.keys()].at(-1);
    const kept = state.views.get(revision);
    const focus = id(focused()?.node);
    if (
      !kept ||
      kept.data !== spec.data ||
      kept.focus !== focus ||
      JSON.stringify(kept.boxes) !== JSON.stringify(now.boxes)
    ) {
      revision = `${state.page}-${state.next++}`;
      state.views.set(revision, { data: spec.data, boxes: now.boxes, focus });
      if (state.views.size > MAX_VIEWS) state.views.delete(state.views.keys().next().value);
    }
    const { canvas } = await picture({ data: spec.data, boxes: now.boxes });
    const small = shrink(canvas, spec.edge);
    let frame;
    // A page full of photographs still has to fit in one reply.
    for (const quality of [0.8, 0.5, 0.25]) {
      frame = await base64(small, { type: "image/jpeg", quality });
      if (frame.length < 440000) break;
    }
    return {
      frame,
      revision,
      width: small.width,
      height: small.height,
      ...elements(small.width / innerWidth),
    };
  }

  // Whether the place the model chose still looks as it did in the picture it saw.
  if (operation === "same") {
    const { gesture, revision } = spec;
    const view = state.views.get(revision);
    if (!view) return false;
    if (gesture.kind === "press" || gesture.kind === "type") {
      const now = id(focused()?.node);
      return now === view.focus || now === state.touched;
    }
    if (gesture.kind === "scroll") return true;
    const { box: area } = read(gesture);
    if (!area) return false;
    const now = covers();
    const [before, after] = await Promise.all([
      picture(view),
      picture({ data: spec.data, boxes: now.boxes }),
    ]);
    const { width, height } = after.canvas;
    if (before.canvas.width !== width || before.canvas.height !== height) return false;
    const left = Math.max(0, area[0], gesture.x - 240);
    const top = Math.max(0, area[1], gesture.y - 120);
    const w = Math.min(width, area[0] + area[2], gesture.x + 240) - left;
    const h = Math.min(height, area[1] + area[3], gesture.y + 120) - top;
    if (w < 1 || h < 1) return false;
    const a = before.ctx.getImageData(left, top, w, h).data;
    const b = after.ctx.getImageData(left, top, w, h).data;
    let changed = 0;
    for (let i = 0; i < a.length; i += 4)
      if (
        Math.abs(a[i] - b[i]) > 48 ||
        Math.abs(a[i + 1] - b[i + 1]) > 48 ||
        Math.abs(a[i + 2] - b[i + 2]) > 48
      )
        changed++;
    // Room for a caret and for picture compression, never for another word.
    return changed <= Math.max(60, (w * h) / 100);
  }

  // For the helper's own second look: the element as Chromium itself finds and names it.
  if (operation === "hit") return place(spec.gesture)?.node ?? null;
  if (operation === "node") return read(spec.gesture).node;

  if (operation === "read") {
    const { facts, node, box: area } = read(spec.gesture);
    return { facts, box: area ?? null, node: id(node) };
  }

  // Everything the person could read on the page when they were asked, secret fields left out.
  if (operation === "text") {
    const parts = [];
    for (const { node } of everything()) {
      if (is(node, "body")) parts.push(node.innerText);
      else if (editable(node) && !secret(node)) parts.push(node.value ?? node.innerText);
      else if (is(node, "select")) parts.push(node.value);
      else if (is(node, "input") && ["checkbox", "radio"].includes(node.type))
        parts.push(String(node.checked));
      if (node.shadowRoot)
        for (const child of node.shadowRoot.children) parts.push(child.innerText ?? "");
    }
    return JSON.stringify(parts);
  }

  // From here to `disarm` a trusted event reaches the page only on the element that was read, while
  // it still says what it said. This runs inside the event itself, so nothing can slip in between.
  if (operation === "arm") {
    const { gesture, submits } = spec;
    const seen = read(gesture);
    if (!seen.node || JSON.stringify([seen.facts, seen.box ?? null]) !== JSON.stringify(spec.seen))
      return false;
    const keys = gesture.kind === "press" || gesture.kind === "type";
    const core = ({ words, text, submits: sends, link, secret: hidden }) =>
      JSON.stringify([words, text, sends, link, hidden]);
    state.expect = {
      node: seen.node,
      passed: [],
      blocked: null,
      submits,
      still: (event) => {
        const target = event.composedPath()[0];
        if (event.type === "submit") return submits;
        const now = keys
          ? factsOf(focused(), true)
          : factsOf(target?.nodeType === 1 ? { node: target, at: seen.at.at ?? seen.at } : null);
        // Enter in a form presses its button, which is the very sending the person said yes to.
        if (keys && event.type === "click")
          return submits || reached(target).found[0] === seen.node;
        return now.node === seen.node && core(now.facts) === core(seen.facts);
      },
    };
    const windows = new Set([window, seen.node.ownerDocument.defaultView]);
    for (const view of windows) {
      if (state.guarded.has(view)) continue;
      state.guarded.add(view);
      for (const type of [
        "pointerdown",
        "mousedown",
        "pointerup",
        "mouseup",
        "click",
        "auxclick",
        "dblclick",
        "contextmenu",
        "keydown",
        "keypress",
        "keyup",
        "beforeinput",
        "submit",
      ])
        view.addEventListener(
          type,
          (event) => {
            const { expect } = state;
            if (!expect || (!event.isTrusted && type !== "submit")) return;
            let still = false;
            try {
              still = !expect.blocked && expect.still(event);
            } catch {
              still = false;
            }
            if (still) return void expect.passed.push(type);
            expect.blocked ??= type;
            event.preventDefault();
            event.stopImmediatePropagation();
          },
          { capture: true },
        );
    }
    return true;
  }
  if (operation === "disarm") {
    const { expect } = state;
    state.expect = null;
    if (!expect) return null;
    state.touched = id(focused()?.node);
    return { passed: expect.passed, blocked: expect.blocked };
  }
  // The list of a native menu opens in a window of its own, which no picture shows.
  if (operation === "focus") {
    const { node, facts } = read(spec.gesture);
    if (facts.role !== "select") return false;
    node.focus();
    state.touched = id(focused()?.node);
    return state.touched === id(node);
  }
  throw new Error("Unknown operation");
}
