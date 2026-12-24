import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../../", import.meta.url);

test("the public front door serves every page of the website, with and without the last slash", () => {
  const open = readFileSync(new URL("infra/secondfire-app/Caddyfile", root), "utf8")
    .match(/^\s*@public path (.+)$/m)[1]
    .split(/\s+/);
  const pages = readdirSync(new URL("apps/www/src/website/pages/", root), { recursive: true })
    .filter((file) => file.endsWith(".astro"))
    .flatMap((file) =>
      ["", "en/"].map((language) =>
        `/${file}`
          .replace(".astro", "")
          .replace("/[...language]", language && `/${language.slice(0, -1)}`),
      ),
    );
  assert.ok(pages.includes("/en/download") && pages.includes("/prezzi"));
  const missing = [...new Set(pages)]
    .flatMap((page) => (page ? [page, `${page}/`] : ["/"]))
    .filter((page) => !open.includes(page));
  assert.deepEqual(missing, [], "Add the pages to @public in infra/secondfire-app/Caddyfile");
});
