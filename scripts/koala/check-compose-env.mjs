import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const baseEnv = {
  PATH: process.env.PATH ?? "",
  HOME: process.env.HOME ?? "",
  RAKAZO_IMAGE: "koala/app",
  RAKAZO_IMAGE_TAG: "test",
};

function composeConfig(file, extraEnv = {}) {
  return spawnSync("docker", ["compose", "-f", file, "config", "--format", "json"], {
    env: { ...baseEnv, ...extraEnv },
    encoding: "utf8",
  });
}

function render(file, extraEnv = {}) {
  const result = composeConfig(file, extraEnv);
  assert.equal(
    result.status,
    0,
    `docker compose config failed for ${file}:\n${result.stderr || result.stdout}`,
  );
  return JSON.parse(result.stdout);
}

// 1. docker-compose.pilot.yml: unset, empty vs unset (-), old-only, new-only, both-set.
{
  const unset = render("apps/koala-pilot/docker-compose.pilot.yml");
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

  const oldEmpty = render("apps/koala-pilot/docker-compose.pilot.yml", {
    KOALA_DISABLED_WORKSPACE_APPS: "",
    KOALA_JOHNNY_ENABLED: "true",
  });
  assert.equal(oldEmpty.services.api.environment.SECONDFIRE_DISABLED_WORKSPACE_APPS, "");
  assert.equal(oldEmpty.services.api.environment.KOALA_DISABLED_WORKSPACE_APPS, "");
  assert.equal(oldEmpty.services.api.environment.SECONDFIRE_JOHNNY_ENABLED, "true");
  assert.equal(oldEmpty.services.api.environment.KOALA_JOHNNY_ENABLED, "true");

  const newOnly = render("apps/koala-pilot/docker-compose.pilot.yml", {
    SECONDFIRE_DISABLED_WORKSPACE_APPS: "",
    SECONDFIRE_JOHNNY_ENABLED: "true",
  });
  assert.equal(newOnly.services.api.environment.SECONDFIRE_DISABLED_WORKSPACE_APPS, "");
  assert.equal(newOnly.services.api.environment.KOALA_DISABLED_WORKSPACE_APPS, "");
  assert.equal(newOnly.services.api.environment.SECONDFIRE_JOHNNY_ENABLED, "true");
  assert.equal(newOnly.services.api.environment.KOALA_JOHNNY_ENABLED, "true");

  const both = render("apps/koala-pilot/docker-compose.pilot.yml", {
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
  const missing = composeConfig("apps/koala-pilot/docker-compose.arkbrain-socket.yml");
  assert.notEqual(
    missing.status,
    0,
    "Expected arkbrain overlay to fail when required variables are unset",
  );

  const oldOnly = render("apps/koala-pilot/docker-compose.arkbrain-socket.yml", {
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
  assert.equal(oldOnly.services.api.volumes[0].source, "/run/arkbrain");

  const newOnly = render("apps/koala-pilot/docker-compose.arkbrain-socket.yml", {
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
  assert.equal(newOnly.services.api.volumes[0].source, "/run/secondfire-arkbrain");

  const both = render("apps/koala-pilot/docker-compose.arkbrain-socket.yml", {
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
  const missing = composeConfig("apps/koala-pilot/docker-compose.desktop-downloads.yml");
  assert.notEqual(
    missing.status,
    0,
    "Expected desktop-downloads overlay to fail when directory is unset",
  );

  const oldOnly = render("apps/koala-pilot/docker-compose.desktop-downloads.yml", {
    KOALA_DESKTOP_DOWNLOADS_DIR: "/srv/old-downloads",
  });
  assert.equal(oldOnly.services.caddy.volumes[1].source, "/srv/old-downloads");

  const newOnly = render("apps/koala-pilot/docker-compose.desktop-downloads.yml", {
    SECONDFIRE_DESKTOP_DOWNLOADS_DIR: "/srv/new-downloads",
  });
  assert.equal(newOnly.services.caddy.volumes[1].source, "/srv/new-downloads");
}

console.log("All real docker compose config dual-read checks passed.");
