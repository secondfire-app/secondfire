// Runs before the deferred entry module, even when its static imports never reach React.
(() => {
  const root = document.getElementById("root");
  const entry = Array.from(document.querySelectorAll('script[type="module"][src]')).at(-1);
  if (!root || !entry) return;

  const key = "secondfire.startupRetry";
  const connection = new AbortController();
  let notice;
  const rendered = new MutationObserver(() => {
    rendered.disconnect();
    connection.abort();
    notice?.remove();
    entry.removeEventListener("error", recover);
    window.removeEventListener("online", recover);
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Storage may be disabled.
    }
  });
  rendered.observe(root, { childList: true });
  entry.addEventListener("error", recover, { once: true });

  function recover() {
    if (root.hasChildNodes()) return;
    if (navigator.onLine) {
      try {
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, "1");
          location.reload();
          return;
        }
      } catch {
        // Only offer manual retry without a persistent loop guard.
      }
    } else {
      window.addEventListener("online", recover, { once: true });
    }
    notice ??= showRetry();
  }

  function showRetry() {
    const italian = navigator.language.split("-")[0] === "it";
    const dark = document.documentElement.dataset.theme === "dark";
    const background = dark ? "#18191c" : "#fff";
    const foreground = dark ? "#fff" : "#18191c";
    const panel = document.createElement("main");
    panel.lang = italian ? "it" : "en";
    panel.style.cssText = `position:fixed;inset:0;display:grid;place-content:center;justify-items:center;gap:16px;padding:24px;text-align:center;font:500 16px/1.5 system-ui;background:${background};color:${foreground}`;
    panel.textContent = italian ? "Impossibile caricare Secondfire." : "Secondfire couldn’t load.";
    const button = document.createElement("button");
    button.style.cssText = `background:${foreground};color:${background};font:inherit;border:0;border-radius:8px;padding:10px 20px`;
    const retry = italian ? "Riprova" : "Try again";
    const offline = italian ? "Senza rete" : "Offline";
    function updateButton() {
      button.disabled = !navigator.onLine;
      button.style.cursor = button.disabled ? "default" : "pointer";
      button.textContent = button.disabled ? offline : retry;
    }
    window.addEventListener("offline", updateButton, { signal: connection.signal });
    window.addEventListener("online", updateButton, { signal: connection.signal });
    updateButton();
    button.onclick = () => {
      if (!root.hasChildNodes() && navigator.onLine) location.reload();
    };
    panel.append(button);
    document.body.append(panel);
    return panel;
  }
})();
