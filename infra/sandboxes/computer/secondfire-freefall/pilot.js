// biome-ignore-all lint/performance/useDomNodeTextContent: only the text a person can see counts.
// Runs in the page helper's isolated world: the page can neither see nor change it. It reads what
// a gesture would really land on, covers secret fields before a picture leaves the computer, and
// turns away a gesture that reaches anything else. It judges nothing: the server does.
async function _pilot(operation, spec) {
  globalThis.__secondfirePilot ??= {
    ids: new WeakMap(),
    secrets: new WeakMap(),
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
  // Letters nobody can see would let one word be read as another.
  const tidy = (text) =>
    String(text ?? "")
      .replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "")
      .replace(/\s+/g, " ")
      .trim();
  // Elements can come from another same-origin frame, whose classes are not this window's.
  const is = (node, ...tags) => tags.includes(node?.localName);
  // Read past the page's own names: a field called "parentElement" would answer for its form.
  const getter = (type, name) => Object.getOwnPropertyDescriptor(type.prototype, name).get;
  const up = getter(Node, "parentElement");
  const inputsOf = getter(HTMLFormElement, "elements");
  const top = Node.prototype.getRootNode;
  const parent = (node) => up.call(node) ?? top.call(node).host ?? null;
  const box = (node, at) => {
    const r = node.getBoundingClientRect();
    return [r.left + at.x, r.top + at.y, r.width, r.height].map((n) => Math.round(n));
  };

  /** Whether this element, or one around it, is turned, mirrored, scaled or bent. */
  const bent = (node) => {
    for (let at = node; at; at = parent(at)) {
      const css = getComputedStyle(at);
      if (
        !/^(?:none|matrix\(1, 0, 0, 1, [^,]+, [^,]+\))$/.test(css.transform) ||
        !["none", "0deg"].includes(css.rotate) ||
        !["none", "1"].includes(css.scale) ||
        !["none", undefined].includes(css.offsetPath) ||
        ![undefined, "normal", "1"].includes(css.zoom)
      )
        return true;
    }
    return false;
  };
  // A frame is read only from the same site and drawn without a transform: anywhere else neither
  // its fields nor the place of a point in it are known.
  const inside = (frame) => {
    if (!is(frame, "iframe", "frame") || bent(frame)) return null;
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
  /** The part of the page a person can write in as a whole: the words in it are not controls. */
  const host = (node) => node?.isContentEditable === true && !up.call(node)?.isContentEditable;
  const editable = (node) => Boolean(node?.matches?.(FIELD)) || node?.isContentEditable === true;
  const held = (node) => String(node.value ?? node.innerText ?? "");
  const card = (text) => {
    for (const [found] of text.matchAll(/\d(?:[\s.-]?\d){12,18}/g)) {
      const sum = [...found.replace(/\D/g, "")].reverse().reduce((total, digit, at) => {
        const n = at % 2 ? digit * 2 : +digit;
        return total + (n > 9 ? n - 9 : n);
      }, 0);
      if (sum % 10 === 0) return true;
    }
    return false;
  };
  /** The words written next to a field that no label names. */
  const beside = (node) => {
    let words = "";
    for (let at = node, depth = 0; at && depth < 3 && !words; at = parent(at), depth++)
      for (let near = at.previousSibling; near && !words; near = near.previousSibling) {
        if (near.nodeType === 1 && (editable(near) || near.querySelector("input,textarea"))) break;
        if (near.nodeType === 3 || !is(near, "script", "style")) words = tidy(near.textContent);
      }
    return words.slice(-80);
  };
  /** A number written over several small fields, as some sites ask for a card. */
  const split = (node) => {
    if (!/^\d{1,6}$/.test(tidy(node.value))) return false;
    const all = [
      ...(node.form ? inputsOf.call(node.form) : top.call(node).querySelectorAll("input")),
    ].filter((other) => other.matches(FIELD));
    const at = all.indexOf(node);
    for (let from = Math.max(0, at - 5); from <= at; from++)
      for (let to = at + 1; to <= Math.min(all.length, from + 6); to++) {
        const digits = all.slice(from, to).map((other) => tidy(other.value));
        if (digits.every((part) => /^\d{1,6}$/.test(part)) && card(digits.join(""))) return true;
      }
    return false;
  };
  const why = (node) => {
    if (node.type === "password") return "password";
    if (!["none", "", undefined].includes(getComputedStyle(node).webkitTextSecurity))
      return "password";
    if (!editable(node)) return null;
    const auto = (node.getAttribute("autocomplete") ?? "").toLowerCase();
    if (/password|one-time-code/.test(auto)) return "password";
    if (/(?:^|\s)cc-/.test(auto) || card(held(node)) || split(node)) return "card";
    const said = naming(node);
    const names = [node.name, node.id, ...(said.length ? said : [beside(node)])]
      .join(" ")
      .replace(/[_-]/g, " ");
    if (CARD.test(names)) return "card";
    return SECRET.test(names) ? "password" : null;
  };
  /**
   * Why the content of a field must never be read, shown or typed by the bot. It stays so: a "show
   * password" button turns the field into an ordinary one.
   */
  const secret = (node) => {
    if (!node?.matches) return null;
    if (state.secrets.has(node)) return state.secrets.get(node);
    const found = why(node);
    if (found) state.secrets.set(node, found);
    return found;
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
  /** What a page writes on an element to hear a press on it, or to make a link do more than open. */
  const SCRIPT =
    /^(?:on(?:(?:dbl|aux)?click|(?:pointer|mouse)(?:down|up)|touch(?:start|end))|ping|formaction|data-(?:turbo-)?(?:method|confirm|remote|stream)|hx-(?:get|post|put|patch|delete|trigger|confirm|on.*))$/;
  const scripted = (node) =>
    node.getAttributeNames().some((name) => SCRIPT.test(name) && node.getAttribute(name).trim());
  const control = (node) =>
    is(node, "a", "area", "button", "input", "select", "textarea", "summary", "option") ||
    host(node) ||
    ROLES.includes(node.getAttribute("role")) ||
    scripted(node);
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
  const shown = (node) => tidy(pressed(node) ? node.value : (node.innerText ?? node.textContent));
  /** Words that only a style adds, before or after an element or one inside it. */
  const styled = (node) => {
    const found = [];
    for (const el of [node, ...Array.from(node.querySelectorAll("*")).slice(0, 200)])
      for (const part of ["::before", "::after"]) {
        const { content } = getComputedStyle(el, part);
        if (content && !["none", "normal"].includes(content))
          found.push(content.replace(/^"(.*)"$/s, "$1"));
      }
    return found;
  };
  const wordsOf = (node) => {
    const pictures = Array.from(node.querySelectorAll?.("img[alt],svg title") ?? [], (el) =>
      el.localName === "title" ? el.textContent : el.getAttribute("alt"),
    );
    const own = pressed(node) ? [node.alt] : [];
    return [
      ...new Set([...own, ...naming(node), ...pictures, ...styled(node)].map(tidy).filter(Boolean)),
    ];
  };
  const submitter = (node) =>
    (is(node, "button") && node.type === "submit") ||
    (is(node, "input") && ["submit", "image"].includes(node.type));
  const web = (address, node) => {
    const url = URL.parse(address, node.baseURI);
    return url && ["http:", "https:"].includes(url.protocol) ? url : null;
  };
  /** Where a link leads. Only one that plainly opens a page of this site is not a script. */
  const linkOf = (node) => {
    if (!is(node, "a", "area") || !node.hasAttribute("href")) return null;
    const url = web(node.getAttribute("href"), node);
    if (!url) return { to: "script" };
    const other = url.origin !== location.origin && { site: url.origin.slice(0, 200) };
    if (node.hasAttribute("download")) return { to: "download", ...other };
    if (scripted(node)) return { to: "script", ...other };
    if (other) return { to: "site", ...other };
    const here = new URL(location.href);
    const path = (url.pathname + url.search + url.hash).slice(0, 2000);
    if (url.pathname !== here.pathname || url.search !== here.search) return { to: "page", path };
    // "#" is how pages mark a link that only runs a script, and "#/orders" one that a script reads.
    if (url.hash.length < 2) return { to: "script" };
    const key = url.hash.slice(1);
    let known = node.ownerDocument.getElementById(key);
    try {
      known ??= node.ownerDocument.getElementById(decodeURIComponent(key));
    } catch {}
    return { to: known ? "section" : "route", path: url.hash.slice(0, 2000) };
  };
  /** Where this control's form goes and what it carries without showing it. */
  const formOf = (node, enter) => {
    const form = node.form ?? node.closest?.("form") ?? null;
    if (!form) return null;
    const inputs = Array.from(inputsOf.call(form));
    // Enter in a field presses the form's first button.
    const by = submitter(node) ? node : enter ? inputs.find(submitter) : null;
    const say = (name) =>
      by?.getAttribute(`form${name}`) ?? Element.prototype.getAttribute.call(form, name) ?? "";
    const url = URL.parse(say("action") || node.baseURI, node.baseURI);
    return {
      button: inputs.some(submitter),
      site: url?.origin ?? "null",
      // Only compared, on this computer: some of it may be private.
      sends: [
        url?.href ?? "",
        say("method"),
        say("enctype"),
        say("target"),
        ...inputs
          .filter((input) => input.type === "hidden")
          .map((input) => [input.name, input.value, input.disabled]),
      ],
    };
  };
  const WRITTEN = ["body", "div", "p", "span", "section", "article", "td", "pre", "blockquote"];
  const roleOf = (node) => {
    const role = node.getAttribute("role");
    // What a page lets people write in stays the button, the link or the picture that it is.
    if (node.matches(FIELD) || (host(node) && WRITTEN.includes(node.localName))) {
      if (!role || ["textbox", "searchbox", "combobox"].includes(role)) return "field";
      return ROLES.includes(role) ? role : "other";
    }
    if (is(node, "select")) return "select";
    if (is(node, "input"))
      return (
        { checkbox: "checkbox", radio: "radio", file: "file", range: "slider" }[node.type] ??
        (submitter(node) || ["button", "reset"].includes(node.type) ? "button" : "other")
      );
    if (ROLES.includes(role)) return role;
    if (is(node, "a", "area")) return "link";
    if (is(node, "button", "summary")) return "button";
    return "other";
  };
  const MAX_NAME = 1000;
  const MAX_NAMES = 16;

  /** What a press, or a key, on this place would act on. */
  const factsOf = (place, keys, enter) => {
    if (!place) return { facts: { role: "none", words: [], text: "" }, node: null };
    if (place.closed)
      return {
        facts: { role: "frame", words: [], text: "" },
        node: place.node,
        box: box(place.node, place.at),
      };
    const { found, drawn } = reached(place.node);
    const page = is(place.node, "body", "html") && !found.length;
    const node = keys ? place.node : (found[0] ?? place.node);
    const role = page ? "page" : is(node, "canvas") ? "drawn" : roleOf(node);
    const form = page ? null : formOf(node, enter);
    const facts = { role, text: page ? "" : shown(node), words: page ? [] : wordsOf(node) };
    if (!found.length && drawn) facts.role = "drawn";
    else if (!found.length && !keys && !page) facts.role = "none";
    // What someone wrote in a field is not its name, and may be private.
    if (role === "field" || role === "select") facts.text = "";
    // Any part of a page can be made writable, a drawn button included: the person sees what it says.
    if (role === "field" && host(node)) {
      facts.input = "part";
      if (shown(node).length <= 80 && !secret(node)) facts.text = shown(node);
    }
    // A control around it hears the same press: what that one says counts, and is shown, as well.
    const outer = found.slice(found.indexOf(node) + 1);
    if (outer.length) {
      facts.nested = true;
      for (const other of outer) {
        const said = editable(other) || is(other, "select") ? "" : shown(other);
        // A whole part of the page is not a name.
        facts.words.push(...wordsOf(other), said.length > 400 ? `${said.slice(0, 399)}…` : said);
      }
      facts.words = [...new Set(facts.words.filter(Boolean))];
    }
    // More than a card can show whole: nobody could say yes to it knowingly.
    const all = [facts.text, ...facts.words];
    if (all.length > MAX_NAMES || all.some((name) => name.length > MAX_NAME)) {
      facts.long = true;
      facts.text = facts.text.slice(0, MAX_NAME);
      facts.words = facts.words.slice(0, MAX_NAMES).map((name) => name.slice(0, MAX_NAME));
    }
    if (role === "field") {
      facts.editable = !node.readOnly && !node.disabled;
      facts.lines = is(node, "textarea") || node.isContentEditable;
      facts.input ??= is(node, "input") ? node.type : node.localName;
    }
    const hidden = page ? null : secret(node);
    if (hidden) facts.secret = hidden;
    if (submitter(node) && form) facts.submits = true;
    if (is(node, "button", "input") && node.type === "reset") facts.resets = true;
    if (form?.button) facts.deferred = true;
    if (!page && scripted(node)) facts.script = true;
    if (node.matches?.(":disabled,[aria-disabled=true]")) facts.disabled = true;
    const link = linkOf(node.closest?.("a[href],area[href]") ?? node);
    if (link) facts.link = link;
    // Another site this leads to, or sends to: the person must read its name.
    const leads = link?.site ?? ((facts.submits || enter) && form ? form.site : location.origin);
    if (leads !== location.origin) facts.leads = leads;
    return {
      facts,
      // What the card does not say, and the page may not change behind it.
      behind: page
        ? []
        : [
            form?.sends ?? null,
            node.checked ?? null,
            is(node, "select") ? node.value : null,
            ...["aria-expanded", "aria-pressed", "aria-checked", "aria-selected"].map((name) =>
              node.getAttribute(name),
            ),
          ],
      node,
      box: page ? [0, 0, innerWidth, innerHeight] : box(node, place.at),
    };
  };

  const place = (gesture) =>
    gesture.kind === "click" || gesture.kind === "scroll" ? hit(gesture.x, gesture.y) : focused();
  const read = (gesture) => {
    const keys = gesture.kind === "press" || gesture.kind === "type";
    const at = place(gesture);
    const seen = factsOf(at, keys, gesture.key === "enter");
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
      const field = is(node, "textarea") || host(node) ? "AXTextArea" : "AXTextField";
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
    const { facts, node, box: area, behind } = read(spec.gesture);
    const link = facts.link && node.closest("a[href],area[href]");
    return {
      facts,
      box: area ?? null,
      node: id(node),
      behind: behind ?? null,
      // The whole address, for the one tab this press may open with it.
      opens: (link && web(link.getAttribute("href"), link)?.href.split("#")[0]) ?? null,
    };
  }

  // Everything the person could read on the page when they were asked, secret fields left out.
  if (operation === "text") {
    const parts = [];
    for (const { node } of everything()) {
      if (is(node, "body")) parts.push(node.innerText);
      // What the page would send, and where, without showing any of it.
      else if (is(node, "form"))
        for (const name of ["action", "method", "enctype", "target"])
          parts.push(Element.prototype.getAttribute.call(node, name));
      else if (is(node, "input") && node.type === "hidden") parts.push(node.name, node.value);
      else if (editable(node) && !secret(node)) parts.push(node.value ?? node.innerText);
      else if (is(node, "select")) parts.push(node.value);
      else if (is(node, "input") && ["checkbox", "radio"].includes(node.type))
        parts.push(String(node.checked));
      if (node.shadowRoot)
        for (const child of node.shadowRoot.children) parts.push(child.innerText ?? "");
    }
    return JSON.stringify(parts);
  }

  // What the page says at the end, for the bot to tell the person: nothing secret, no picture.
  if (operation === "report") {
    let text = "";
    const fields = [];
    const hide = [];
    for (const { node } of everything()) {
      if (is(node, "body")) text += `${node.innerText}\n`;
      if (node.shadowRoot)
        for (const el of node.shadowRoot.children) text += `${el.innerText ?? ""}\n`;
      if (secret(node)) hide.push(node.innerText, node.value);
      else if (is(node, "select") || (editable(node) && !node.isContentEditable)) {
        const value = is(node, "select") ? node.selectedOptions[0]?.label : node.value;
        if (value) fields.push(`${naming(node)[0] ?? beside(node)}: ${value}`);
      }
    }
    text = [text, ...fields]
      .join("\n")
      .replace(/\n\s*\n+/g, "\n")
      .trim();
    for (const words of hide) if (words?.trim()) text = text.replaceAll(words, "•••");
    // A card written on the page itself, outside any field.
    text = text.replace(/\d(?:[\s.-]?\d){12,18}/g, (digits) => (card(digits) ? "•••" : digits));
    return {
      url: location.href.slice(0, 2000),
      title: tidy(document.title).slice(0, 200),
      text: text.slice(0, 12000),
    };
  }

  // Everything this press could send with it, for the person to read whole before they say yes. What
  // the page does not show is told apart. Values nobody may read stay on this computer.
  if (operation === "draft") {
    const { node } = read(spec.gesture);
    if (!node) return null;
    const PEOPLE =
      /[^\s@]+@[^\s@]+\.[^\s@]+|(?:\+|00)\d[\d\s().-]{7,}|\p{L}{2,}(?:[\s,;:.!?'’-]+\p{L}+){2,}/u;
    const all = everything().map((entry) => entry.node);
    const writes = (field) => editable(field) && (host(field) || field.matches(FIELD));
    const filled = (field) => writes(field) && !secret(field) && held(field).trim();
    const within = (inner, outer) => {
      for (let at = inner; at; at = parent(at)) if (at === outer) return true;
      return false;
    };
    let form = node.form ?? node.closest?.("form") ?? null;
    let around = form;
    if (!form) {
      const fields = all.filter(filled);
      const long = (field) => is(field, "textarea") || host(field);
      for (let at = node; at && !around; at = parent(at)) {
        const mine = fields.filter((field) => within(field, at));
        if (!mine.length) continue;
        // Far from the button, a search box somewhere on the page is no message.
        if (!is(at, "body", "html", "main") || mine.some(long)) around = at;
        else return null;
      }
      // The recipient can be a little further up than the message.
      const WHOLE = "dialog,[role=dialog],[role=form],form,article,section,main,[role=main]";
      for (let at = around; at; at = parent(at))
        if (at.matches(WHOLE)) {
          around = at;
          break;
        }
      if (around && is(around, "form")) form = around;
    }
    if (!around) return null;
    const own = form ? new Set(inputsOf.call(form)) : null;
    const mine = all.filter(
      (field) =>
        own?.has(field) || (within(field, around) && !(own && field.form && field.form !== form)),
    );
    const fields = [];
    const hidden = [];
    for (const field of mine) {
      if (field.matches(":disabled")) continue;
      const label = (naming(field)[0] ?? (editable(field) ? beside(field) : "")).slice(0, 200);
      const add = (kind, value, more) =>
        fields.push({
          kind,
          label: label || tidy(field.getAttribute("name")).slice(0, 200),
          ...(field.getAttribute("name") && { name: field.getAttribute("name").slice(0, 200) }),
          value,
          ...more,
        });
      if (secret(field)) {
        if (!held(field)) continue;
        hidden.push(held(field));
        add("secret", "");
      } else if (is(field, "input") && field.type === "hidden") {
        hidden.push(field.value);
        if (PEOPLE.test(field.value)) add("hidden", field.value);
      } else if (is(field, "input") && field.type === "file") {
        for (const file of field.files) {
          if (file.size > 8_000_000) return { long: true };
          const bytes = new Uint8Array(await file.arrayBuffer());
          let text = "";
          for (let i = 0; i < bytes.length; i += 8192)
            text += String.fromCharCode(...bytes.subarray(i, i + 8192));
          add("file", file.name, { data: btoa(text), size: file.size });
        }
      } else if (is(field, "select")) {
        for (const option of field.selectedOptions)
          if (option.value) add("choice", option.value, { said: tidy(option.label) });
      } else if (is(field, "input") && ["checkbox", "radio"].includes(field.type)) {
        if (field.checked) add("choice", field.value, { said: "✓" });
      } else if (submitter(field) || (is(field, "input", "button") && !field.matches(FIELD))) {
        if (field.value) hidden.push(field.value);
      } else if (writes(field) && held(field).trim()) {
        add("text", held(field));
        // The words of a link do not say where it goes.
        if (host(field))
          for (const link of field.querySelectorAll("[href],[src]"))
            fields.push({
              kind: "link",
              label: tidy(link.innerText).slice(0, 200),
              value: link.getAttribute("href") ?? link.getAttribute("src"),
            });
      }
    }
    if (!fields.some(({ kind }) => ["text", "file", "secret"].includes(kind))) return null;
    const size = fields.reduce(
      (sum, { label, value, said }) => sum + label.length + value.length + (said?.length ?? 0),
      0,
    );
    if (fields.length > 40 || size > 20_000) return { long: true };
    return { title: tidy(document.title).slice(0, 200), fields, hidden };
  }

  // The form around a password field, when it is a plain one to sign in with: one name, one password,
  // one button, on this very site. Anything else is left to the person.
  if (operation === "login") {
    const { node } = read(spec.gesture);
    const form = node?.form;
    if (!form || node.type !== "password" || node.ownerDocument !== document) return null;
    if (/new-password/.test(node.getAttribute("autocomplete") ?? "")) return null;
    if (top.call(node) !== document || bent(form)) return null;
    const seen = (field) => {
      const css = getComputedStyle(field);
      const r = field.getBoundingClientRect();
      return (
        css.visibility === "visible" && Number(css.opacity) > 0.1 && r.width > 1 && r.height > 1
      );
    };
    const inputs = Array.from(inputsOf.call(form)).filter((field) => !field.matches(":disabled"));
    const shows = inputs.filter((field) => seen(field) && field.type !== "hidden");
    const passwords = inputs.filter((field) => field.type === "password");
    const names = shows.filter(
      (field) => is(field, "input") && ["text", "email", "tel"].includes(field.type),
    );
    const buttons = shows.filter(submitter);
    const rest = shows.filter(
      (field) =>
        ![...passwords, ...names, ...buttons].includes(field) &&
        !is(field, "fieldset", "output") &&
        field.type !== "checkbox" &&
        !(is(field, "button") && field.type === "button"),
    );
    if (passwords.length !== 1 || names.length !== 1 || buttons.length !== 1 || rest.length)
      return null;
    const [name] = names;
    const [button] = buttons;
    if (secret(name) || name.readOnly || node.readOnly) return null;
    const { site, sends } = formOf(button);
    if (site !== location.origin || (sends[3] && sends[3] !== "_self")) return null;
    const middle = (field) => {
      const [x, y, w, h] = box(field, { x: 0, y: 0 });
      return { x: Math.round(x + w / 2), y: Math.round(y + h / 2) };
    };
    if (
      [name, node, button].some((field) => {
        const { x, y } = middle(field);
        return reached(hit(x, y)?.node).found[0] !== field;
      })
    )
      return null;
    state.login = { username: name, password: node };
    return { ...middle(button) };
  }
  // The mark goes in only where the login was found, and only there it can be read back.
  if (operation === "mark") {
    const field = state.login?.[spec.field];
    if (!field?.isConnected || field.type === "hidden") return false;
    if (spec.mark)
      return field.value === spec.mark && (spec.field !== "password" || field.type === "password");
    field.focus();
    field.select();
    return (
      document.activeElement === field && (spec.field !== "password" || field.type === "password")
    );
  }
  if (operation === "unmark") {
    const { set } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    for (const field of Object.values(state.login ?? {}))
      if (field.isConnected) set.call(field, "");
    state.login = null;
    return true;
  }

  // What a field holds, before and after a gesture that was held back.
  if (operation === "holds") {
    const node = focused()?.node;
    return node && editable(node) ? [id(node), held(node)] : null;
  }

  // From here to `disarm` a trusted event reaches the page only on the element that was read, while
  // it still says what it said. This runs inside the event itself, so nothing can slip in between.
  if (operation === "arm") {
    const { gesture, submits } = spec;
    const seen = read(gesture);
    const core = ({ facts, behind }) => JSON.stringify([facts, behind?.[0]]);
    if (
      !seen.node ||
      JSON.stringify([seen.facts, seen.box ?? null, seen.behind ?? null]) !==
        JSON.stringify(spec.seen)
    )
      return false;
    const keys = gesture.kind === "press" || gesture.kind === "type";
    state.expect = {
      node: seen.node,
      passed: [],
      blocked: null,
      sends: null,
      now: () => {
        const now = read(gesture);
        return now.node === seen.node && core(now) === core(seen);
      },
      submits,
      still: (event) => {
        const target = event.composedPath()[0];
        if (event.type === "submit") return submits;
        const now = keys
          ? read(gesture)
          : factsOf(target?.nodeType === 1 ? { node: target, at: seen.at.at ?? seen.at } : null);
        // Enter in a form presses its button, which is the very sending the person said yes to.
        if (keys && event.type === "click")
          return submits || reached(target).found[0] === seen.node;
        return now.node === seen.node && core(now) === core(seen);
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
            if (type === "submit" && expect.blocked === type) {
              const by = event.submitter ?? event.target;
              const to =
                by.getAttribute("formaction") ??
                Element.prototype.getAttribute.call(event.target, "action");
              expect.sends = URL.parse(to || by.baseURI, by.baseURI)?.origin ?? "null";
            }
            event.preventDefault();
            event.stopImmediatePropagation();
          },
          { capture: true },
        );
    }
    return true;
  }
  // The pointer is there and nothing is pressed yet: a page can change what it shows for that alone.
  if (operation === "still") return state.expect?.now() === true && !state.expect.blocked;
  if (operation === "disarm") {
    const { expect } = state;
    state.expect = null;
    if (!expect) return null;
    state.touched = id(focused()?.node);
    return { passed: expect.passed, blocked: expect.blocked, sends: expect.sends };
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
