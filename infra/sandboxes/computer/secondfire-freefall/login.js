// Only the isolated top frame keeps the token and references between preview and consent.
function _loginTarget(operation, spec) {
  const { site, session, entry } = spec;
  let state = globalThis.__secondfireLogin;
  if (window !== top || !document.hasFocus() || document.visibilityState !== "visible") return null;
  if (operation === "release") {
    if (!state?.active || !state.opening || state.session !== session || state.entry !== entry)
      return null;
    state.cancel();
    return { ...state.preview, age: Math.ceil(performance.now() - state.armed) };
  }

  // Template contents are inert. No login page scripts, resources or cookies
  // participate in the anonymous preview, even on a different foreground site.
  const opening = typeof spec.html === "string";
  let root = document;
  if (opening) {
    if (operation !== "prepare") return null;
    const template = document.createElement("template");
    template.innerHTML = spec.html;
    root = template.content;
  } else if (
    !isSecureContext ||
    location.origin !== site ||
    location.href !== entry ||
    document.readyState !== "complete"
  )
    return null;
  const forms = root.querySelectorAll("form");
  if (
    forms.length !== 1 ||
    root.querySelector("iframe, frame, object, embed, base, dialog[open], [contenteditable]")
  )
    return null;
  const form = forms[0];
  const controls = [...root.querySelectorAll("input, button, select, textarea")];
  const fields = controls.filter((node) => node.type !== "hidden");
  const username = fields.find(
    (node) => node instanceof HTMLInputElement && ["email", "text"].includes(node.type),
  );
  const password = fields.find(
    (node) => node instanceof HTMLInputElement && node.type === "password",
  );
  const submit = fields.find((node) => node instanceof HTMLButtonElement && node.type === "submit");
  const action = URL.parse(form.getAttribute("action") || entry, entry);
  if (!action) return null;
  const nativePost = () =>
    action.protocol === "https:" &&
    action.origin === site &&
    action.href === site + action.pathname &&
    form.enctype === "application/x-www-form-urlencoded" &&
    !action.username &&
    !action.password &&
    URL.parse(form.getAttribute("action") || entry, entry)?.href === action.href &&
    form.getAttribute("method")?.toLowerCase() === "post" &&
    ["", "_self"].includes(form.getAttribute("target") || "") &&
    !form.matches("[novalidate], [onsubmit], [onformdata], [oninput], [onchange]") &&
    !submit.matches(
      "[formaction], [formmethod], [formtarget], [formnovalidate], [formenctype], [onclick]",
    );
  if (
    !username ||
    !password ||
    !submit ||
    fields.length !== 3 ||
    !nativePost() ||
    submit.childElementCount ||
    !submit.textContent.trim() ||
    controls.some((node) => node.form !== form || !form.contains(node)) ||
    !username.name ||
    !password.name ||
    username.name === password.name ||
    [username, password].some(
      (node) => node.value || node.readOnly || node.matches("[onchange], [oninput]"),
    ) ||
    username.autocomplete === "new-password" ||
    password.autocomplete === "new-password"
  )
    return null;

  const boxes = [];
  for (const node of fields) {
    if (
      node.matches(":disabled, [aria-disabled=true], [role]") ||
      node.closest("[hidden], [inert], [aria-hidden=true]")
    )
      return null;
    if (opening) continue;
    const rect = node.getBoundingClientRect();
    if (
      !node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
      rect.left < 0 ||
      rect.top < 0 ||
      rect.right > innerWidth ||
      rect.bottom > innerHeight ||
      rect.width < 8 ||
      rect.height < 8 ||
      document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) !== node
    )
      return null;
    boxes.push(rect.toJSON());
  }
  const button = submit.textContent.trim();
  const labels = Array.from(root.querySelectorAll("label"), (label) => [
    label.htmlFor,
    label.textContent.trim(),
  ]);
  const signature = JSON.stringify([
    entry,
    action.href,
    button,
    labels,
    controls.map((node) => [
      node.tagName,
      node.name,
      node.type,
      node.id,
      node.autocomplete,
      node.required,
      node.getAttribute("placeholder"),
      node.getAttribute("pattern"),
      node.getAttribute("maxlength"),
      node.getAttribute("aria-labelledby"),
      node.getAttribute("aria-label"),
      node.closest("label")?.textContent.trim(),
    ]),
  ]);
  const layout = JSON.stringify([signature, boxes]);
  if (operation === "prepare") {
    state?.cancel();
    const controller = new AbortController();
    const observer = new MutationObserver(() => state.cancel());
    state = {
      session,
      form,
      username,
      password,
      submit,
      layout,
      entry,
      opening,
      active: true,
      armed: performance.now(),
      preview: {
        token: Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"),
        path: action.pathname,
        button,
        signature,
        box: boxes[fields.indexOf(submit)],
        inputs: opening ? [] : [boxes[fields.indexOf(username)], boxes[fields.indexOf(password)]],
      },
      cancel() {
        this.active = false;
        observer.disconnect();
        controller.abort();
        clearTimeout(this.timer);
      },
    };
    const options = { capture: true, signal: controller.signal };
    for (const event of [
      "blur",
      "pagehide",
      "visibilitychange",
      "popstate",
      "hashchange",
      "pointerdown",
      "keydown",
      "input",
      "submit",
    ]) {
      window.addEventListener(event, () => state.cancel(), options);
    }
    observer.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    state.timer = setTimeout(() => state.cancel(), 600_000);
    globalThis.__secondfireLogin = state;
  }
  if (
    !state?.active ||
    state.opening !== opening ||
    state.session !== session ||
    state.form !== form ||
    state.username !== username ||
    state.password !== password ||
    state.submit !== submit ||
    state.layout !== layout
  )
    return null;
  if (operation !== "execute")
    return { ...state.preview, age: Math.ceil(performance.now() - state.armed) };
  if (opening || spec.token !== state.preview.token || !(Date.now() < spec.expiresAt)) return null;
  state.cancel();
  // Native same-origin POST only. Keep the two setters, the click and cleanup
  // in one synchronous task, before paint or another snapshot can run.
  const values = spec.values;
  if (!values?.username || !values.password) return null;
  // Removing a CSP meta element does not undo its policy. The host gates
  // the request instead, without changing the site's policy.
  const markers = {
    username: `${crypto.randomUUID()}@example.test`,
    password: crypto.randomUUID(),
  };
  const expected = new URLSearchParams();
  for (const node of controls) {
    if (!node.name || node.matches(":disabled")) continue;
    expected.append(
      node.name,
      node === username ? markers.username : node === password ? markers.password : node.value,
    );
  }
  const events = new AbortController();
  const options = { capture: true, signal: events.signal };
  let submitted = false;
  window.addEventListener("click", (event) => event.stopImmediatePropagation(), options);
  window.addEventListener(
    "submit",
    (event) => {
      event.stopImmediatePropagation();
      // A capture listener could change POST to GET during the click.
      // Refuse even a malformed destination before the browser serializes it.
      try {
        submitted =
          event.target === form &&
          event.submitter === submit &&
          !event.defaultPrevented &&
          !document.querySelector("base") &&
          password.type === "password" &&
          nativePost() &&
          Date.now() < spec.expiresAt;
      } finally {
        if (!submitted) event.preventDefault();
      }
    },
    options,
  );
  window.addEventListener("formdata", (event) => event.stopImmediatePropagation(), options);
  try {
    username.value = values.username;
    password.value = values.password;
    if (
      username.value !== values.username ||
      password.value !== values.password ||
      !username.validity.valid ||
      !password.validity.valid ||
      Date.now() >= spec.expiresAt
    )
      return null;
    // A page listener can call form.submit() before our click handler. Never
    // expose the real values to a listener, a queued GET or browser history.
    username.value = markers.username;
    password.value = markers.password;
    submit.click();
    return submitted && { body: expected.toString(), markers };
  } finally {
    username.value = "";
    password.value = "";
    events.abort();
  }
}
