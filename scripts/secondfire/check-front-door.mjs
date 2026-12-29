#!/usr/bin/env node
// Runs the real front door on an invented site and an invented application, and asks for every
// public path. Needs the local image named in infra/secondfire-app/docker-compose.yml.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { expectDocker } from "./cutover-lib.mjs";

expectDocker(process.env.EXPECT_DOCKER);
const id = `sf-front-door-${process.pid}`;
const folder = path.resolve("infra/secondfire-app");
const image = /image: (\S+)/.exec(readFileSync(`${folder}/docker-compose.yml`, "utf8"))[1];
const dir = mkdtempSync(path.join(tmpdir(), `${id}-`));
const file = (name, text) => {
  mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  writeFileSync(path.join(dir, name), text);
};
const docker = (...args) => {
  const result = spawnSync("docker", args, { encoding: "utf8" });
  assert.equal(result.status, 0, `docker ${args[0]}: ${result.stderr}`);
  return result.stdout.trim();
};

const pages = ["/", "/prezzi/", "/download/", "/guida/"].flatMap((page) => [
  page,
  `/en${{ "/prezzi/": "/pricing/", "/guida/": "/guide/" }[page] ?? page}`,
]);
const files = ["/_astro/a.css", "/fonts/a.woff2", "/secondfire/a.svg"].concat([
  "/robots.txt",
  "/sitemap-index.xml",
  "/sitemap-0.xml",
]);
const app = ["/app", "/app/chat", "/sign-in", "/sign-in/email", "/forgot-password"].concat(
  ["/reset-password", "/join/a", "/invite/a", "/mcp/oauth/callback", "/assets/a.js", "/api/a"],
  ["/rpc/a", "/computer-screen/a", "/novnc/a", "/downloads/desktop/a", "/downloads/mobile/a"],
);
const appFiles = [
  ...["", "/survey", "/model", "/account-manager.webp", "/chief-of-staff.webp"],
  ...["/coding-agent.webp", "/inbox-manager.webp", "/sales-outbound.webp"],
]
  .map((name) => `/onboarding${name}`)
  .concat(
    ["/avatar-custom/pixar.webp", "/avatar-custom/anime.webp", "/avatar-custom/pixel.webp"],
    ["/theme.js", "/instance-theme.css", "/site.webmanifest", "/build-id"],
    ["/html-viewer.html", "/mcp-app-viewer.html", "/web-push/worker.js"],
  );
const signIn = ["/login", "/login/", "/signin", "/signin/", "/setup", "/setup/"];
const writes = ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const spellings = [
  "//theme.js",
  "/./theme.js",
  "/THEME.JS",
  "/%74heme.js",
  "/a/../theme.js",
].concat([
  "/Onboarding/Model",
  "/onboarding//model",
  "/onboarding%2fmodel",
  "/avatar-custom/./pixar.webp",
]);
const closed = ["/integrations/callback", "/computers/sign-in/callback"].concat([
  "/messaging/slack/callback",
  "/sso/callback",
  "/internal/health",
  // Its scope is the whole host, so it would control the public pages too.
  "/sw.js",
  // Closed on purpose: sign-up, administration, public links and what this host does not offer.
  ...["/sign-up", "/admin", "/admin/access", "/p/a", "/page/a", "/review", "/redeem/a"],
  ...["/integrations/setup", "/account/export", "/account/import"],
  // Files this build does not use, and neighbors of the open ones.
  ...["/app-icons/a.webp", "/icon-192.png", "/instance-theme/font/0.woff2", "/web-push/a"],
  ...["/html-viewer.html/a", "/theme.js.map", "/onboarding-a", "/login/a", "/setup/a"],
  ...["/onboarding/", "/onboarding/a.webp", "/onboarding/bot", "/onboarding/model/a"],
  ...["/avatar-custom", "/avatar-custom/", "/avatar-custom/a.webp", "/web-push/", "/app-a"],
  // The same closed files behind slashes, dots, percent signs and capitals.
  ...["//sw.js", "/./sw.js", "/SW.JS", "/%73w.js", "/%2e%2e/sw.js", "/onboarding/../sw.js"],
  ...["/onboarding/%2e%2e/sw.js", "/onboarding%2f..%2fsw.js", "/onboarding/..%2fsw.js"],
  ...["/web-push/worker.js/../../sw.js", "/web-push/worker.js%2f..%2f..%2fsw.js", "/sw.js%3fa"],
  ...["/web-push/..%5csw.js", "/theme.js/", "/theme.js%00", "/theme.js%2ea", "/%252e%252e/sw.js"],
  ...["/onboarding//../sign-up", "/avatar-custom/..//admin", "/theme.js;a", "/login%2f..%2fadmin"],
  "/health",
  "/other",
]);

let port;
const ask = (url, { method = "GET", host = "secondfire.app" } = {}) =>
  new Promise((resolve, reject) => {
    const request = http.request(
      { host: "127.0.0.1", port, path: url, method, headers: { host } },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (part) => {
          body += part;
        });
        response.on("end", () =>
          resolve({ status: response.statusCode, location: response.headers.location, body }),
        );
      },
    );
    request.on("error", reject);
    request.end();
  });

try {
  for (const page of pages) file(`site${page}index.html`, `page ${page}`);
  for (const name of files) file(`site${name}`, `file ${name}`);
  file("site/private.txt", "not listed");
  file("app/Caddyfile", ':5173 {\n\trespond "app {host} {uri}"\n}\n');
  for (const name of ["", "/site", "/app"]) chmodSync(`${dir}${name}`, 0o755);

  const run = ["run", "-d", "--network", id, "--pull", "never"];
  docker("network", "create", id);
  docker(
    ...[...run, "--name", `${id}-app`, "--network-alias", "stack-caddy"],
    ...["-v", `${dir}/app/Caddyfile:/etc/caddy/Caddyfile:ro`, image],
  );
  docker(
    ...[...run, "--name", id, "-p", "127.0.0.1::8080"],
    ...["-v", `${folder}/Caddyfile:/etc/caddy/Caddyfile:ro`, "-v", `${dir}/site:/srv/static:ro`],
    image,
  );
  port = Number(docker("port", id, "8080").split(":").at(-1));
  for (let left = 50; ; left -= 1) {
    const ready = await ask("/app").catch(() => undefined);
    if (ready?.status === 200) break;
    assert.ok(left, "The front door did not start");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  for (const page of pages) {
    assert.deepEqual(await ask(page), { status: 200, location: undefined, body: `page ${page}` });
    if (page === "/") continue;
    const short = await ask(page.slice(0, -1));
    assert.equal(short.status, 308, page.slice(0, -1));
    assert.equal(new URL(short.location, `http://secondfire.app${page}`).pathname, page);
  }
  for (const name of files) assert.equal((await ask(name)).body, `file ${name}`, name);
  for (const url of ["/", "/prezzi/"])
    assert.equal((await ask(url, { method: "POST" })).status, 405, url);
  for (const url of app) assert.equal((await ask(url)).body, `app secondfire.app ${url}`, url);
  for (const url of appFiles) {
    assert.equal((await ask(url)).body, `app secondfire.app ${url}`, url);
    assert.equal((await ask(url, { method: "HEAD" })).status, 200, url);
    for (const method of writes) assert.equal((await ask(url, { method })).status, 405, url);
  }
  // Another spelling reaches only a file that is open, as the app reads it.
  for (const url of spellings) {
    const { status, body } = await ask(url);
    assert.deepEqual({ status, body }, { status: 200, body: `app secondfire.app ${url}` });
    assert.equal((await ask(url, { method: "POST" })).status, 405, url);
  }
  // The app decides on every method of its own routes.
  for (const url of ["/api/a", "/rpc/a"])
    for (const method of writes)
      assert.equal((await ask(url, { method })).body, `app secondfire.app ${url}`, url);
  for (const url of signIn) {
    for (const method of writes) assert.equal((await ask(url, { method })).status, 404, url);
    const { status, location } = await ask(`${url}?next=%2F%2Fexample.com&token=a`);
    assert.deepEqual({ status, location }, { status: 302, location: "/sign-in" }, url);
  }
  for (const url of [...closed, "/private.txt"]) assert.equal((await ask(url)).status, 404, url);
  assert.equal(
    (await ask("/sso/callback", { host: "doctorbed.secondfire.app" })).body,
    "app doctorbed.secondfire.app /sso/callback",
  );
  assert.equal((await ask("/", { host: "example.com" })).status, 404);
  const asked =
    pages.length * 2 -
    1 +
    files.length +
    app.length +
    appFiles.length +
    spellings.length +
    signIn.length +
    closed.length;
  console.log(`The front door answers as it must on ${asked} paths.`);
} finally {
  for (const args of [
    ["rm", "-f", id, `${id}-app`],
    ["network", "rm", id],
  ])
    spawnSync("docker", args);
  rmSync(dir, { recursive: true, force: true });
}
