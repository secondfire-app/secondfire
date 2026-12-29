// Builds an invented install of the version before the rename, shaped like a real one: nine
// Compose files, fixed addresses, services that are off on purpose, and a front door that was
// started by hand. The previous names appear only here.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const REVISION = "7697c1408c";
/** The commit of the images that are ready to be installed. The scripts here are newer. */
export const READY = "1f5e0ea1121fbfcbe66f5e66250a8d3adb55f538";
export const PREVIOUS = {
  project: "koala-team",
  preset: "apps/koala-pilot",
  api: "/api/koala-pilot",
  tables: "koala",
};
/** The database of api and worker, named in the environment file. */
export const DATABASE = "invented";
/**
 * The PostgreSQL container was made before the environment file named a database. It still has the
 * default name in POSTGRES_DB, and that database is still there, with every table and no row.
 */
export const LEFTOVER = "rakazo";
export const HOST = "secondfire.app";
/** The installer keeps the address that people already have. */
export const INSTALLER = "Koala-Team.dmg";
export const DOOR_PORT = 5381;
export const STACK_PORT = 5173;
/** Names saved in the database move too, so both sides are compared with the new spelling. */
export const NEW_SPELLING = (sql) => `replace(${sql}, 'koala', 'secondfire')`;
/** A person's own words are not a name of the app: no version may change them. */
export const OWN_WORDS = "The koala sleeps in the eucalyptus.";
export const newSpelling = (text) => text.replaceAll("koala", "secondfire");

export const PAGES = [
  "/",
  "/en/",
  "/prezzi/",
  "/en/pricing/",
  "/download/",
  "/en/download/",
].concat(["/guida/", "/en/guide/"]);

/** Services that are off on purpose, each in the network of another one. */
export const SLEEPING = [
  ["model-api", "api"],
  ["model-worker", "worker"],
];

const override = (project, sleeping) => `name: ${project}
services:
  caddy:
    ports: !override ["127.0.0.1:${STACK_PORT}:5173"]
  migrate:
    environment: { CHECKPOINT_DISABLE: "1" }
  api:
    environment: { RAKAZO_MODEL_PROVIDER_ALLOWLIST: "" }
  worker:
    environment: { RAKAZO_MODEL_PROVIDER_ALLOWLIST: "" }
  supervisor: { build: !reset null, pull_policy: never }
  computer: { build: !reset null, pull_policy: never }
${sleeping
  .map(
    ([name, beside]) => `  ${name}:
    image: \${RAKAZO_IMAGE}:\${RAKAZO_IMAGE_TAG}
    pull_policy: never
    network_mode: "service:${beside}"
    command: ["sleep", "infinity"]
    init: true
    restart: unless-stopped
    depends_on: { ${beside}: { condition: service_started } }
`,
  )
  .join("")}networks:
  edge: { ipam: { config: [{ subnet: 10.200.90.0/24, gateway: 10.200.90.1 }] } }
  app:
    internal: false
    driver_opts: !reset null
    ipam: { config: [{ subnet: 10.200.91.0/24 }] }
  data: { ipam: { config: [{ subnet: 10.200.92.0/24 }] } }
  control: { ipam: { config: [{ subnet: 10.200.93.0/24 }] } }
`;

// The invented key opens nothing, and the mail provider's name leads back to the container.
const mailKey = (dir) => `services:
  api:
    command: ["node", "--enable-source-maps", "--env-file=/run/secrets/mail-key-env", "dist/index.js"]
    environment:
      EMAIL_API_KEY: !reset null
      EMAIL_PROVIDER: resend
      EMAIL_FROM: "Secondfire <noreply@example.com>"
    secrets: [{ source: mail-key-env, target: mail-key-env }]
    extra_hosts: ["api.resend.com:127.0.0.1"]
  worker:
    extra_hosts: ["api.resend.com:127.0.0.1"]
secrets:
  mail-key-env: { file: ${dir}/mail-key.env }
`;

const mailFilter = (dir) => `services:
  api:
    volumes: &key
      - type: bind
        source: ${dir}/mail-filter.json
        target: /run/secrets/model-armor-credentials.json
        read_only: true
        bind: { create_host_path: false }
  worker:
    volumes: *key
`;

const stackCaddyfile = `{
	auto_https off
	admin off
	servers {
		trusted_proxies static private_ranges
	}
}

:5173 {
	encode zstd gzip
	header X-Content-Type-Options nosniff

	@api path /health /api/* /rpc/*
	handle @api {
		reverse_proxy api:3100 {
			lb_try_duration 10s
			header_up X-Forwarded-For {client_ip}
		}
	}

	import koala-desktop-downloads/*.caddy

	handle {
		reverse_proxy web:5173 {
			lb_try_duration 10s
		}
	}
}
`;

const secret = () => randomBytes(32).toString("hex");

function settings(dir, image, tag, computerTag, socket) {
  const origin = `https://${HOST}`;
  return {
    ...{ NODE_ENV: "production", GIT_SHA: tag, API_URL: origin, WEB_ORIGIN: origin },
    ...{ BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: secret(), ENCRYPTION_KEY: secret() },
    ...{ RAKAZO_HOST: HOST, RAKAZO_ALLOWED_HOSTS: `${HOST},doctorbed.${HOST}` },
    ...{ RAKAZO_IMAGE: image, RAKAZO_IMAGE_TAG: tag },
    ...{ RAKAZO_COMPUTER_IMAGE: "secondfire/computer", RAKAZO_COMPUTER_IMAGE_TAG: computerTag },
    ...{ RAKAZO_COMPUTER_MEMORY: "2g", CADDYFILE_PATH: `${dir}/stack.Caddyfile` },
    ...{ POSTGRES_DB: DATABASE, POSTGRES_PASSWORD: secret(), POSTGRES_APP_PASSWORD: secret() },
    ...{ POSTGRES_SHARED_BUFFERS: "256MB", POSTGRES_EFFECTIVE_CACHE_SIZE: "512MB" },
    ...{ POSTGRES_MEMORY_LIMIT: "1g", SCREEN_PROXY_SECRET: secret() },
    ...{ SANDBOX_PROVIDER: "docker", SANDBOX_SUPERVISOR_TOKEN: secret() },
    ...{ SANDBOX_COMPUTER_EGRESS: "auto", SANDBOX_MAX_COMPUTERS_PER_SPACE: "0" },
    ...{ AUTH_PASSWORD_ENABLED: "true", AUTH_RATE_LIMIT_ENABLED: "false" },
    ...{ SIGNUPS_ENABLED: "false", COMPUTER_SETTINGS_ENABLED: "true", ANALYTICS_PROVIDER: "none" },
    ...{ CONTENT_ENCRYPTION: "on", SECRET_STORE: "encrypted", MASTER_KEY_PROVIDER: "local" },
    ...{ CLOUD_AGENT_PROVIDER: "none", PAYMENT_WALLET_PROVIDER: "none", EMAIL_PROVIDER: "resend" },
    // No model answers here, so nothing can be spent.
    ...{ PI_DEFAULT_PROVIDER: "local", PI_DEFAULT_CREDENTIALS: "host" },
    ...{ RAKAZO_LOCAL_MODELS: "invented", RAKAZO_LOCAL_MODELS_URL: "http://127.0.0.1:9/v1" },
    ...{ RAKAZO_LIVE_MODEL_CATALOG: "off", PHONE_CALLS_ENABLED: "false" },
    SECONDFIRE_COMPUTER_LAB: "",
    SECONDFIRE_SITE_DIR: `${dir}/site`,
    KOALA_ARKBRAIN_SOCKET_DIR: socket.dir,
    KOALA_ARKBRAIN_SOCKET_GID: String(socket.gid),
    KOALA_ARKBRAIN_ALLOWED_SOCKETS: `${socket.dir}/${socket.name}`,
    KOALA_DESKTOP_DOWNLOADS_DIR: `${dir}/downloads`,
    KOALA_MOBILE_UPDATES_DIR: `${dir}/mobile-updates`,
    KOALA_EMAIL_CHANGE_ENABLED: "true",
    KOALA_JOHNNY_ENABLED: "",
  };
}

/** The changes of step 5 of the guide: new names, new images, the new project. */
const newSettings = (previous, image, tag) => ({
  ...Object.fromEntries(
    Object.entries(previous).map(([key, value]) => [key.replace(/^KOALA_/, "SECONDFIRE_"), value]),
  ),
  ...{ GIT_SHA: tag, RAKAZO_IMAGE: image, RAKAZO_IMAGE_TAG: tag, RAKAZO_COMPUTER_IMAGE_TAG: tag },
  COMPOSE_PROJECT_NAME: "secondfire",
});

/** Writes every file of the host, today's and the new copies. Returns the values of the guide. */
export function writeHost({
  dir,
  checkout,
  tools,
  previousCheckout,
  image,
  tags,
  dockerName,
  sleeping = SLEEPING,
  socket = { dir: `${dir}/memory-socket`, name: "memory.sock", gid: process.getgid() },
}) {
  const write = (name, text, mode = 0o644) => {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text, { mode });
  };
  const envText = (values) =>
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}\n`)
      .join("");
  for (const page of PAGES) write(`site${page}index.html`, `<html>public page ${page}</html>\n`);
  write("site/fonts/invented.woff2", "font");
  write("site/_astro/invented.css", "style");
  write(`downloads/${INSTALLER}`, "invented installer");
  write("mobile-updates/bundles/invented.js", "invented bundle");
  mkdirSync(socket.dir, { recursive: true });
  write("mail-key.env", "EMAIL_API_KEY=invented\n");
  write("mail-filter.json", "{}\n");
  write("stack.Caddyfile", stackCaddyfile);
  // The front door in use reaches the stack by the name of its container.
  write(
    "door.Caddyfile",
    readFileSync(`${checkout}/infra/secondfire-app/Caddyfile`, "utf8").replaceAll(
      "stack-caddy:",
      `${PREVIOUS.project}-caddy-1:`,
    ),
  );
  write("host-old/compose.override.yml", override(PREVIOUS.project, sleeping));
  write("host-old/mail-key.compose.yml", mailKey(dir));
  write("host-old/mail-filter.compose.yml", mailFilter(dir));
  cpSync(`${dir}/host-old`, `${dir}/host-new`, { recursive: true });
  write("host-new/compose.override.yml", override("secondfire", sleeping));
  const previous = settings(dir, image, tags.previous, tags.previous, socket);
  write("old.env", envText(previous), 0o600);
  // This invented install uses the default pin. Keep it through the return window.
  const compose = readFileSync(`${previousCheckout}/infra/compose/docker-compose.prod.yml`, "utf8");
  const pin = /\{POSTGRES_IMAGE:-([^}]+)\}/.exec(compose)?.[1];
  if (!pin) throw new Error("Missing PostgreSQL image in the previous checkout.");
  const next = { ...newSettings(previous, image, tags.next), POSTGRES_IMAGE: pin };
  write("new.env", envText(next), 0o600);
  mkdirSync(`${dir}/backup`, { mode: 0o700 });
  chmodSync(dir, 0o755);
  return {
    DOCKER_NAME: dockerName,
    PREVIOUS: PREVIOUS.project,
    NEW: checkout,
    TOOLS: tools,
    OLD: previousCheckout,
    OLD_PRESET: `${previousCheckout}/${PREVIOUS.preset}`,
    NEW_HOST: `${dir}/host-new`,
    OLD_HOST: `${dir}/host-old`,
    NEW_ENV: `${dir}/new.env`,
    OLD_ENV: `${dir}/old.env`,
    BACKUP: `${dir}/backup`,
  };
}

/** The front door as it was started: by hand, on the default bridge and on the edge network. */
export function startFrontDoor(dir) {
  const run = (...args) => {
    const result = spawnSync("docker", args, { encoding: "utf8" });
    if (result.status !== 0) throw new Error(`docker ${args[0]}: ${result.stderr}`);
  };
  run(
    ...["run", "-d", "--name", "secondfire-app", "--restart", "unless-stopped"],
    ...["--user", "10001:10001", "--read-only", "--cap-drop", "ALL"],
    ...["--security-opt", "no-new-privileges", "-p", `127.0.0.1:${DOOR_PORT}:8080`],
    ...["--mount", `type=bind,src=${dir}/door.Caddyfile,dst=/etc/caddy/Caddyfile,readonly`],
    ...["--mount", `type=bind,src=${dir}/site,dst=/srv/static,readonly`, "caddy:2.11.9"],
    ...["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"],
  );
  run("network", "connect", `${PREVIOUS.project}_edge`, "secondfire-app");
}
