// Run after the static build. Supply a separate output directory for local previews.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";

const output = process.argv[2];
if (!output) throw new Error("Supply an output directory for the offline preview.");
const build = join(import.meta.dirname, "../../dist");
const types = { ".webp": "image/webp", ".svg": "image/svg+xml", ".woff": "font/woff" };

function asset(file) {
  const type = types[extname(file)];
  if (!type) throw new Error("Unexpected preview asset: " + file);
  return "data:" + type + ";base64," + readFileSync(join(build, file)).toString("base64");
}

// This function runs inside the local HTML. Short blob URLs keep the shared modules
// singletons and avoid recording the full source as a URL in every browser trace event.
function register(modules) {
  const imports = {};
  for (const [name, code] of Object.entries(modules)) {
    imports[name] = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  }
  const map = document.createElement("script");
  map.type = "importmap";
  map.textContent = JSON.stringify({ imports });
  document.head.append(map);
}

const modules = {};
for (const name of readdirSync(join(build, "_astro"))) {
  if (!name.endsWith(".js")) continue;
  const code = readFileSync(join(build, "_astro", name), "utf8");
  modules["@sf/" + name] = code.replace(/"(\.\/[^"]+?\.js)"/g, (_, file) =>
    JSON.stringify("@sf/" + basename(file)),
  );
}
// Escape markup in module strings before inserting it in a script element.
const sources = JSON.stringify(modules).replace(/</g, "\\u003C");
const bootstrap = "<script>(" + register.toString() + ")(" + sources + ");</script>";

const pages = {
  "/": "index.html",
  "/en/": "en.html",
  "/guida/": "guida.html",
  "/en/guide/": "guide.html",
  "/prezzi/": "prezzi.html",
  "/en/pricing/": "pricing.html",
  "/download/": "download.html",
  "/en/download/": "en-download.html",
};

function preview(route) {
  const html = readFileSync(join(build, route, "index.html"), "utf8")
    .replace(/(href|action)="(\/[^"#]*)(#[^"]*)?"/g, (match, attr, route, hash = "") =>
      pages[route] ? `${attr}="./${pages[route]}${hash}"` : match,
    )
    .replace(/<link[^>]*rel="preload"[^>]*as="font"[^>]*>/g, "")
    .replace(/<link rel="stylesheet" href="(\/_astro\/[^"]+\.css)">/g, (_, path) => {
      const css = readFileSync(join(build, path), "utf8");
      return "<style>" + css.replace(/url\((\/[^)]+)\)/g, (_, url) => "url(" + asset(url) + ")") + "</style>";
    })
    .replace(/<script type="module" src="\/_astro\/([^"]+\.js)"><\/script>/g, (_, name) =>
      '<script type="module">import "@sf/' + name + '";</script>',
    )
    .replace(/"\/_astro\/([^"]+\.js)"/g, (_, name) => JSON.stringify("@sf/" + name))
    .replace(/src="(\/_astro\/[^"]+\.webp)"/g, (_, file) => 'src="' + asset(file) + '"')
    .replace(/"(\/secondfire\/[^"]+)"/g, (_, path) => JSON.stringify(asset(path)));
  const guide = route === "/guida/" || route === "/en/guide/";
  if ((guide && !html.includes('component-url="@sf/')) || /(?:href|src|srcset|action)="\//.test(html)) {
    throw new Error("Expected self-contained Secondfire pages. Check the static build.");
  }
  return html.includes('"@sf/') ? html.replace("</head>", () => bootstrap + "</head>") : html;
}

mkdirSync(output, { recursive: true });
for (const [route, target] of Object.entries(pages)) {
  writeFileSync(join(output, target), preview(route), { flag: "wx" });
}
