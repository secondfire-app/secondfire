// biome-ignore-all lint/performance/useDomNodeTextContent: only the text a person can see counts.
// Runs with pilot.js, in the same world, with what that one can already do.
// Everything a press could send with it, for the person to read whole before they say yes. What the
// page does not show is told apart. Values nobody may read stay on this computer.
async function _pilotDraft(spec, page) {
  const {
    read,
    everything,
    editable,
    host,
    FIELD,
    secret,
    held,
    is,
    parent,
    inputsOf,
    submitter,
    naming,
    beside,
    tidy,
    formOf,
  } = page;
  /** What the browser itself would send of this form: where, how, and each value under its name. */
  const sealed = (form, by) => {
    const { sends } = formOf(by ?? form);
    const entries = [];
    // The list of a form leaves its image buttons out.
    const mine = Array.from(inputsOf.call(form));
    for (const field of by && !mine.includes(by) ? [...mine, by] : mine) {
      const { name } = field;
      if (
        field.matches(":disabled") ||
        field.closest("datalist") ||
        (submitter(field) && field !== by)
      )
        continue;
      if (is(field, "input") && field.type === "image") {
        for (const axis of ["x", "y"])
          entries.push([name ? `${name}.${axis}` : axis, { point: axis }]);
        continue;
      }
      if (
        !name ||
        is(field, "object", "output", "fieldset") ||
        (is(field, "input", "button") && ["button", "reset"].includes(field.type))
      )
        continue;
      if (is(field, "select"))
        for (const option of field.options) {
          if (option.selected && !option.disabled && !option.closest("optgroup")?.disabled)
            entries.push([name, option.value]);
        }
      else if (is(field, "input") && ["checkbox", "radio"].includes(field.type)) {
        if (field.checked) entries.push([name, field.value]);
      } else if (is(field, "input") && field.type === "file") {
        for (const file of field.files) entries.push([name, { file: file.name }]);
        if (!field.files.length) entries.push([name, { file: "" }]);
      } else if (
        is(field, "input") &&
        field.type === "hidden" &&
        name.toLowerCase() === "_charset_"
      )
        entries.push([name, "UTF-8"]);
      // A field of the page's own making keeps its value where only the browser reads it.
      else entries.push([name, is(field, "input", "textarea", "button") ? field.value : null]);
      const direction = field.getAttribute("dirname");
      if (direction && is(field, "input", "textarea"))
        entries.push([direction, getComputedStyle(field).direction]);
    }
    return { url: sends[0].split("#")[0], method: sends[1], enctype: sends[2], entries };
  };
  const here = {
    title: tidy(document.title).slice(0, 200),
    here: location.href.split("#")[0],
    agent: navigator.userAgent,
  };
  // Nothing to read beforehand: all that such a press sends is told once it tries to.
  const bare = { ...here, bare: true, fields: [], hidden: [], secrets: [], form: null };
  const { node } = read(spec.gesture);
  if (!node || spec.bare) return bare;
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
      else return bare;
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
  if (!around) return bare;
  const own = form ? new Set(inputsOf.call(form)) : null;
  const mine = all.filter(
    (field) =>
      own?.has(field) || (within(field, around) && !(own && field.form && field.form !== form)),
  );
  // The button this press works, whose own value goes along with the form.
  const by = submitter(node)
    ? node
    : form && !node.matches("button,input[type=button]")
      ? Array.from(inputsOf.call(form)).find(submitter)
      : null;
  const fields = [];
  // What the page keeps to itself: [name, value]. `secrets` never go further than this computer.
  const hidden = [];
  const secrets = [];
  let attached = 0;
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
      secrets.push(held(field));
      add("secret", "");
    } else if (is(field, "input") && field.type === "hidden") {
      hidden.push([field.name, field.value]);
    } else if (is(field, "input") && field.type === "file") {
      for (const file of field.files) {
        attached += file.size;
        // Chromium tells what a request carries at up to seven times its size, and Pilot reads 32 MB of that.
        if (attached > 4_000_000) return { long: true };
        const bytes = new Uint8Array(await file.arrayBuffer());
        let text = "";
        for (let i = 0; i < bytes.length; i += 8192)
          text += String.fromCharCode(...bytes.subarray(i, i + 8192));
        add("file", file.name, { data: btoa(text), size: file.size, mime: file.type });
      }
    } else if (is(field, "select")) {
      for (const option of field.selectedOptions)
        if (option.value) add("choice", option.value, { said: tidy(option.label) });
    } else if (is(field, "input") && ["checkbox", "radio"].includes(field.type)) {
      if (field.checked) add("choice", field.value, { said: "✓" });
    } else if (submitter(field) || (is(field, "input", "button") && !field.matches(FIELD))) {
      if (field === by && field.name) hidden.push([field.name, field.value]);
    } else if (writes(field) && held(field).trim()) {
      add("text", held(field), host(field) && { html: field.innerHTML });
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
  // A form that is sent says something also when nobody can write in it.
  if (!(form && by) && !fields.some(({ kind }) => ["text", "file", "secret"].includes(kind)))
    return bare;
  const size = fields.reduce(
    (sum, { label, value, said }) => sum + label.length + value.length + (said?.length ?? 0),
    0,
  );
  if (fields.length > 40 || size > 20_000) return { long: true };
  return { ...here, fields, hidden, secrets, form: form && sealed(form, by) };
}

/** Where on the screen a text that is written in several pieces has any of these words, `at` its frame. */
function _pilotWhere({ at, pieces, text }, words) {
  const boxes = [];
  let start = 0;
  const starts = pieces.map(({ data }) => {
    const from = start;
    start += data.length;
    return from;
  });
  const place = (offset) => {
    const piece = starts.findLastIndex((from) => from <= offset);
    return [pieces[piece], offset - starts[piece]];
  };
  for (const word of words)
    for (let from = text.indexOf(word); from >= 0; from = text.indexOf(word, from + 1)) {
      const range = pieces[0].ownerDocument.createRange();
      range.setStart(...place(from));
      const [last, offset] = place(from + word.length - 1);
      range.setEnd(last, offset + 1);
      for (const r of range.getClientRects())
        boxes.push([r.left + at.x, r.top + at.y, r.width, r.height].map((n) => Math.round(n)));
    }
  return boxes;
}
