import { isSecondfirePilot, readSecondfireEnv } from "@secondfire/core";

export function commandLabEnabled(env = process.env) {
  return (
    (env.NODE_ENV === "development" || env.NODE_ENV === "test") &&
    isSecondfirePilot(env) &&
    readSecondfireEnv("COMPUTER_LAB", env) === "1" &&
    env.AGENT_RUNTIME === "scripted" &&
    env.SANDBOX_PROVIDER === "fake"
  );
}

// The provider marks a control request inside the sealed target. The proxy supplies view_only
// after checking the lease. A preview has no second page, field, script or submit target.
export function commandLabScreen(query: URLSearchParams) {
  const manual = query.get("manual") === "1" && query.get("view_only") === "false";
  return `<!doctype html>
<html class="noVNC_connected" lang="it"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Computer di prova</title>
<style>
:root{color-scheme:light dark;font:100% system-ui,sans-serif}
html,body{height:100%;overflow:hidden;margin:0}
body{background:Canvas;color:CanvasText;text-align:center}
main{height:100%;overflow-y:${manual ? "auto" : "hidden"};overscroll-behavior:contain}
section{box-sizing:border-box;min-height:100%;display:grid;place-content:center;gap:1rem;padding:1rem}
small{color:GrayText}
strong{font-size:clamp(1.25rem,5vw,2rem)}
input{display:block;width:9em;margin:.75rem auto 0;padding:.6em;border:1px solid GrayText;border-radius:.5em;text-align:center;font:inherit}
input:invalid+span{visibility:hidden}
span{display:block;margin-top:.75rem}
</style>
</head><body>
<main>
<section>
  <small>Computer di prova · 1 / 2</small>
  <strong>Codice a pagina 2</strong>
</section>
${
  manual
    ? `<section>
  <small>Computer di prova · 2 / 2</small>
  <strong>LUNA7</strong>
  <div>
    <label for="code">Ricopia il codice</label>
    <input id="code" required pattern="LUNA7" maxlength="5" autocomplete="off"
      autocorrect="off" spellcheck="false" autocapitalize="characters">
    <span role="status">Codice corretto</span>
  </div>
</section>`
    : ""
}
</main>
</body></html>`;
}
