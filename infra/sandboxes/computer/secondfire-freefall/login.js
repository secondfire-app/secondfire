// Runs only in the top frame's isolated world. Keep references, never field values,
// across the three approvals. No input event can submit a half-approved login.
function _loginTarget(operation, spec) {
  const { site, session, step, box, label } = spec;
  if (
    window !== top ||
    !isSecureContext ||
    location.protocol !== "https:" ||
    location.origin !== site ||
    location.username ||
    location.password ||
    !document.hasFocus() ||
    document.visibilityState !== "visible" ||
    document.readyState !== "complete" ||
    document.forms.length !== 1 ||
    document.querySelector("iframe, frame, object, embed, base, dialog[open], [contenteditable]")
  )
    return null;

  const form = document.forms[0];
  const controls = [...document.querySelectorAll("input, button, select, textarea")];
  const fields = controls.filter((node) => node.type !== "hidden");
  const username = fields.find(
    (node) => node instanceof HTMLInputElement && ["email", "text"].includes(node.type),
  );
  const password = fields.find(
    (node) => node instanceof HTMLInputElement && node.type === "password",
  );
  const submit = fields.find((node) => node instanceof HTMLButtonElement && node.type === "submit");
  const target = { username, password, submit }[step];
  const action = new URL(form.getAttribute("action") || location.href, document.baseURI);
  const nativePost = () =>
    action.protocol === "https:" &&
    action.origin === site &&
    action.href === site + action.pathname &&
    form.enctype === "application/x-www-form-urlencoded" &&
    !action.username &&
    !action.password &&
    new URL(form.getAttribute("action") || location.href, document.baseURI).href === action.href &&
    form.getAttribute("method")?.toLowerCase() === "post" &&
    ["", "_self"].includes(form.getAttribute("target") || "") &&
    !form.matches("[novalidate], [onsubmit], [onformdata], [oninput], [onchange]") &&
    !submit.matches(
      "[formaction], [formmethod], [formtarget], [formnovalidate], [formenctype], [onclick]",
    );
  if (
    !target ||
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
    const rect = node.getBoundingClientRect();
    if (
      node.matches(":disabled, [aria-disabled=true], [role]") ||
      node.closest("[hidden], [inert], [aria-hidden=true]") ||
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
  if (
    document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) !== target ||
    (step === "submit" && submit.textContent.trim() !== label)
  )
    return null;

  const layout = JSON.stringify([location.href, action.href, boxes, submit.textContent]);
  let state = globalThis.__secondfireLogin;
  if (operation === "prepare" && step === "username") {
    if (state?.session === session) return null;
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
      step,
      active: true,
      armed: performance.now(),
      token: null,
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
    globalThis.__secondfireLogin = state;
  }
  if (
    !state?.active ||
    state.step !== step ||
    state.session !== session ||
    state.form !== form ||
    state.username !== username ||
    state.password !== password ||
    state.submit !== submit ||
    state.layout !== layout
  )
    return null;
  if (operation === "prepare") {
    if (state.token) return null;
    state.token = crypto.randomUUID();
    clearTimeout(state.timer);
    state.timer = setTimeout(() => state.cancel(), 600_000);
  }
  if (!state.token) return null;
  if (operation !== "execute")
    return {
      path: action.pathname,
      token: state.token,
      age: Math.ceil(performance.now() - state.armed),
    };
  if (spec.token !== state.token || !(Date.now() < spec.expiresAt)) return null;
  state.token = null;
  if (step !== "submit") {
    state.step = step === "username" ? "password" : "submit";
    return true;
  }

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
