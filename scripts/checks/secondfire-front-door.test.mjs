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

test("the public front door serves the files the app loads outside its bundle", () => {
  const read = (file) => readFileSync(new URL(file, root), "utf8");
  const door = read("infra/secondfire-app/Caddyfile");
  const open = door.match(/^\s*@appFiles path (.+)$/m)[1].split(/\s+/);
  const files = [
    ...read("apps/web/index.html").matchAll(/(?:rel="manifest" href|<script src)="([^"]+)"/g),
    ...read("packages/contracts/src/clients/content-security-policy.ts").matchAll(
      /_VIEWER_PATH = "([^"]+)"/g,
    ),
    ...[
      "components/account/SignupSurvey.tsx",
      "components/account/PlanIntro.tsx",
      "pages/shell/bots/avatar-pack-picker.tsx",
    ].flatMap((file) => [
      ...read(`apps/web/src/${file}`).matchAll(/"(\/(?:onboarding|avatar-custom)\/[^"]+)"/g),
    ]),
  ].map(([, file]) => file);
  assert.equal(files.length, 13);
  assert.deepEqual(
    files.filter((file) => !open.includes(file)),
    [],
    "Add the files to @appFiles in infra/secondfire-app/Caddyfile",
  );
  assert.ok(!open.some((file) => file.includes("*")), "Name each file, not its folder");
  assert.ok(
    !/\/sw\.js(?= |$)/m.test(door.replace(/#.*/g, "")),
    "/sw.js would control the public pages",
  );
});
