// Runs in the bundled demo's isolated world. No command, script or grant comes from the page.
function _localPanel(stage, data) {
  const find = (selector) => document.querySelector(selector);
  const stop = find("#stop");
  const next = find("#next");
  const button = find("#document");
  if (stage === "share") {
    const panel = find("#record");
    find("#site").textContent = data.site;
    find("main").dataset.secondfireCompany = data.company;
    find("h1").textContent = data.company;
    document.documentElement.lang = data.language;
    find("#description").textContent = data.description;
    find("#record p").textContent = data.contents;
    stop.textContent = data.stop;
    button.dataset.secondfireDocument = panel.dataset.secondfireRecord = data.record;
    find("h2").textContent = data.record;
    button.textContent = data.label;
    button.onclick = (event) => {
      if (event.isTrusted || !globalThis.__secondfireRecord?.posted) return;
      panel.hidden = false;
      button.setAttribute("aria-expanded", "true");
    };
    stop.onclick = (event) => {
      if (!event.isTrusted) return;
      globalThis.__secondfireRecord?.cancel();
      window.close();
    };
  }
  find("#question").textContent = data.title;
  find("#detail").textContent = data.detail;
  next.hidden = !data.action;
  if (!data.action) {
    if (stage === "finished") {
      stop.textContent = data.close;
      stop.focus();
    }
    return true;
  }
  stop.focus();
  next.textContent = data.action;
  return new Promise((resolve) => {
    next.onclick = (event) => {
      if (!event.isTrusted || !document.hasFocus() || document.visibilityState !== "visible")
        return;
      next.onclick = null;
      next.hidden = true;
      stop.focus();
      resolve(true);
    };
  });
}
