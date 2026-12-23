import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const baseEnv = {
  PATH: process.env.PATH ?? "",
  HOME: process.env.HOME ?? "",
  RAKAZO_IMAGE: "koala/app",
  RAKAZO_IMAGE_TAG: "test",
  POSTGRES_APP_PASSWORD: "placeholder-app-password",
  POSTGRES_PASSWORD: "placeholder-owner-password",
  SANDBOX_SUPERVISOR_TOKEN: "placeholder-supervisor-token",
  SCREEN_PROXY_SECRET: "placeholder-screen-secret",
};

function composeConfig(files, extraEnv = {}) {
  const args = ["compose", ...files.flatMap((file) => ["-f", file]), "config", "--format", "json"];
  return spawnSync("docker", args, {
    env: { ...baseEnv, ...extraEnv },
    encoding: "utf8",
  });
}

function render(files, extraEnv = {}) {
  const result = composeConfig(files, extraEnv);
  assert.equal(
    result.status,
    0,
    `docker compose config failed for ${files.join(" + ")}:\n${result.stderr || result.stdout}`,
  );
  return JSON.parse(result.stdout);
}

const PILOT_STACK = [
  "infra/compose/docker-compose.images.yml",
  "apps/secondfire/docker-compose.pilot.yml",
];
const ARKBRAIN_STACK = [...PILOT_STACK, "apps/secondfire/docker-compose.arkbrain-socket.yml"];
const STACK_CADDY = [
  "infra/compose/docker-compose.prod.yml",
  "apps/secondfire/docker-compose.pilot.yml",
  "apps/secondfire/docker-compose.stack-caddy.yml",
];
const DOWNLOADS_STACK = [
  "infra/compose/docker-compose.prod.yml",
  "apps/secondfire/docker-compose.pilot.yml",
  "apps/secondfire/docker-compose.desktop-downloads.yml",
];

// 1. docker-compose.pilot.yml: unset, empty vs unset (-), old-only, new-only, both-set.
{
  const unset = render(PILOT_STACK);
  assert.equal(unset.services.api.environment.SECONDFIRE_PILOT, "1");
  assert.equal(unset.services.api.environment.KOALA_PILOT, "1");
  assert.equal(
    unset.services.api.environment.SECONDFIRE_DISABLED_WORKSPACE_APPS,
    "mail,calendar,collections",
  );
  assert.equal(
    unset.services.api.environment.KOALA_DISABLED_WORKSPACE_APPS,
    "mail,calendar,collections",
  );
  assert.equal(unset.services.api.environment.SECONDFIRE_JOHNNY_ENABLED, "");
  assert.equal(unset.services.api.environment.KOALA_JOHNNY_ENABLED, "");

  const oldEmpty = render(PILOT_STACK, {
    KOALA_DISABLED_WORKSPACE_APPS: "",
    KOALA_JOHNNY_ENABLED: "true",
  });
  assert.equal(oldEmpty.services.api.environment.SECONDFIRE_DISABLED_WORKSPACE_APPS, "");
  assert.equal(oldEmpty.services.api.environment.KOALA_DISABLED_WORKSPACE_APPS, "");
  assert.equal(oldEmpty.services.api.environment.SECONDFIRE_JOHNNY_ENABLED, "true");
  assert.equal(oldEmpty.services.api.environment.KOALA_JOHNNY_ENABLED, "true");

  const newOnly = render(PILOT_STACK, {
    SECONDFIRE_DISABLED_WORKSPACE_APPS: "",
    SECONDFIRE_JOHNNY_ENABLED: "true",
  });
  assert.equal(newOnly.services.api.environment.SECONDFIRE_DISABLED_WORKSPACE_APPS, "");
  assert.equal(newOnly.services.api.environment.KOALA_DISABLED_WORKSPACE_APPS, "");
  assert.equal(newOnly.services.api.environment.SECONDFIRE_JOHNNY_ENABLED, "true");
  assert.equal(newOnly.services.api.environment.KOALA_JOHNNY_ENABLED, "true");

  const both = render(PILOT_STACK, {
    SECONDFIRE_DISABLED_WORKSPACE_APPS: "mail",
    KOALA_DISABLED_WORKSPACE_APPS: "calendar",
    SECONDFIRE_JOHNNY_ENABLED: "false",
    KOALA_JOHNNY_ENABLED: "true",
  });
  assert.equal(both.services.api.environment.SECONDFIRE_DISABLED_WORKSPACE_APPS, "mail");
  assert.equal(both.services.api.environment.KOALA_DISABLED_WORKSPACE_APPS, "mail");
  assert.equal(both.services.api.environment.SECONDFIRE_JOHNNY_ENABLED, "false");
  assert.equal(both.services.api.environment.KOALA_JOHNNY_ENABLED, "false");
}

// 2. docker-compose.arkbrain-socket.yml: nested :? must fail when neither is set,
//    and must succeed when ONLY SECONDFIRE_* or ONLY KOALA_* or both are set.
{
  const missing = composeConfig(ARKBRAIN_STACK);
  assert.notEqual(
    missing.status,
    0,
    "Expected arkbrain overlay to fail when required variables are unset",
  );
  assert.match(
    missing.stderr,
    /Set the (?:allowed Arkbrain socket paths|Arkbrain socket group ID|Arkbrain socket directory)/,
  );

  const oldOnly = render(ARKBRAIN_STACK, {
    KOALA_ARKBRAIN_ALLOWED_SOCKETS: "/run/arkbrain/old.sock",
    KOALA_ARKBRAIN_SOCKET_GID: "999",
    KOALA_ARKBRAIN_SOCKET_DIR: "/run/arkbrain",
  });
  assert.equal(
    oldOnly.services.api.environment.SECONDFIRE_ARKBRAIN_ALLOWED_SOCKETS,
    "/run/arkbrain/old.sock",
  );
  assert.equal(
    oldOnly.services.api.environment.KOALA_ARKBRAIN_ALLOWED_SOCKETS,
    "/run/arkbrain/old.sock",
  );
  assert.deepEqual(oldOnly.services.api.group_add, ["999"]);
  assert.ok(oldOnly.services.api.volumes.some((v) => v.source === "/run/arkbrain"));

  const newOnly = render(ARKBRAIN_STACK, {
    SECONDFIRE_ARKBRAIN_ALLOWED_SOCKETS: "/run/arkbrain/new.sock",
    SECONDFIRE_ARKBRAIN_SOCKET_GID: "998",
    SECONDFIRE_ARKBRAIN_SOCKET_DIR: "/run/secondfire-arkbrain",
  });
  assert.equal(
    newOnly.services.api.environment.SECONDFIRE_ARKBRAIN_ALLOWED_SOCKETS,
    "/run/arkbrain/new.sock",
  );
  assert.equal(
    newOnly.services.api.environment.KOALA_ARKBRAIN_ALLOWED_SOCKETS,
    "/run/arkbrain/new.sock",
  );
  assert.deepEqual(newOnly.services.api.group_add, ["998"]);
  assert.ok(newOnly.services.api.volumes.some((v) => v.source === "/run/secondfire-arkbrain"));

  const both = render(ARKBRAIN_STACK, {
    SECONDFIRE_ARKBRAIN_ALLOWED_SOCKETS: "/run/arkbrain/new.sock",
    KOALA_ARKBRAIN_ALLOWED_SOCKETS: "/run/arkbrain/old.sock",
    SECONDFIRE_ARKBRAIN_SOCKET_GID: "998",
    KOALA_ARKBRAIN_SOCKET_GID: "999",
    SECONDFIRE_ARKBRAIN_SOCKET_DIR: "/run/secondfire-arkbrain",
    KOALA_ARKBRAIN_SOCKET_DIR: "/run/arkbrain",
  });
  assert.equal(
    both.services.api.environment.SECONDFIRE_ARKBRAIN_ALLOWED_SOCKETS,
    "/run/arkbrain/new.sock",
  );
  assert.equal(
    both.services.api.environment.KOALA_ARKBRAIN_ALLOWED_SOCKETS,
    "/run/arkbrain/new.sock",
  );
}

// 3. docker-compose.desktop-downloads.yml: nested :? must fail when unset, succeed with old or new.
{
  const missing = composeConfig(DOWNLOADS_STACK);
  assert.notEqual(
    missing.status,
    0,
    "Expected desktop-downloads overlay to fail when directory is unset",
  );
  assert.match(missing.stderr, /Set the desktop downloads directory/);

  const oldOnly = render(DOWNLOADS_STACK, {
    KOALA_DESKTOP_DOWNLOADS_DIR: "/srv/old-downloads",
  });
  assert.ok(oldOnly.services.caddy.volumes.some((v) => v.source === "/srv/old-downloads"));

  const newOnly = render(DOWNLOADS_STACK, {
    SECONDFIRE_DESKTOP_DOWNLOADS_DIR: "/srv/new-downloads",
  });
  assert.ok(newOnly.services.caddy.volumes.some((v) => v.source === "/srv/new-downloads"));
}

// 4. docker-compose.stack-caddy.yml: the front door reaches the stack's Caddy by a name
// that does not depend on the Compose project, and Caddy keeps its other networks.
{
  const caddy = render(STACK_CADDY).services.caddy;
  assert.deepEqual(caddy.networks.edge?.aliases, ["stack-caddy"]);
  assert.ok("app" in caddy.networks, "Caddy must stay on the app network");
  const frontDoor = readFileSync("infra/secondfire-app/Caddyfile", "utf8");
  const upstreams = [...frontDoor.matchAll(/reverse_proxy\s+(\S+)/g)].map((match) => match[1]);
  assert.ok(upstreams.length > 0);
  assert.deepEqual([...new Set(upstreams)], ["stack-caddy:5173"]);
}

console.log("All real docker compose config dual-read checks passed.");
