#!/usr/bin/env node
// Builds the API and the worker the way production does and starts them from dist, where a bare
// package name no longer resolves. Typecheck and unit tests run from source and miss that.
// Needs `pnpm db:generate` first. Without a database each server must get past loading its modules
// and stop at the configuration it was not given. With CI_POSTGRES_URL naming an empty database
// (required on GitHub), both then start in full, ask npm for the model catalog only while its
// switch is on, and stop cleanly. Requests to npm are recorded and refused, so nothing leaves the machine.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { serverBuildOptions } from "../build-server.mjs";

const repo = path.resolve(import.meta.dirname, "../..");
const MODELS = "packages/adapters/src/runtime/pi/models";
const SERVERS = [
  { app: "api", stopsAt: "Set BETTER_AUTH_SECRET and ENCRYPTION_KEY", ready: "api listening" },
  { app: "worker", stopsAt: "DATABASE_URL", ready: "worker ready" },
];

// What the feature reads only when a new release appears, run from the same folder as the server.
const CATALOG_PROBE = `
import { loadDefaultSigstoreTrust } from "./${MODELS}/secondfire-npm-verify.ts";
import {
  dynamicCatalogGeneration,
  startSecondfireDynamicCatalogRefresh,
} from "./${MODELS}/secondfire-dynamic-catalog.ts";
globalThis.fetch = () => Promise.reject(new Error("offline"));
startSecondfireDynamicCatalogRefresh();
dynamicCatalogGeneration();
const { npmKeys, trustMaterial } = loadDefaultSigstoreTrust();
if (!npmKeys.length || !trustMaterial.tlogs.length) throw new Error("empty trust");
console.log("catalog ready");
`;

const NPM_ASKED = "asked npm for the model catalog";
const OFFLINE_PRELOAD = `
const local = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input.url ?? input);
  if (["127.0.0.1", "localhost"].includes(url.hostname)) return local(input, init);
  if (url.hostname === "registry.npmjs.org" && url.pathname.includes("pi-ai"))
    console.log("${NPM_ASKED}");
  throw new Error("offline");
};
`;

function start(args, cwd, env, onOutput = () => {}) {
  const child = spawn(process.execPath, ["--enable-source-maps", ...args], {
    cwd,
    env: { PATH: process.env.PATH ?? "", NODE_ENV: "production", ...env },
    timeout: 60_000,
    killSignal: "SIGKILL",
  });
  return new Promise((resolve, reject) => {
    let output = "";
    const collect = (chunk) => {
      output += chunk;
      onOutput(output, child);
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.once("error", reject);
    child.once("close", (code) => resolve({ code, output }));
  });
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const databaseUrl = process.env.CI_POSTGRES_URL;
assert.ok(
  databaseUrl || !process.env.GITHUB_ACTIONS,
  "CI_POSTGRES_URL is missing, so the servers cannot be started in full",
);
const createdFolders = SERVERS.map(({ app }) => path.join(repo, "apps", app, "dist")).filter(
  (folder) => !existsSync(folder),
);
const work = await mkdtemp(path.join(tmpdir(), "secondfire-server-boot-"));
const probes = [];
const failures = [];
const check = (name, passed, output) => {
  if (passed) console.log(`ok: ${name}`);
  else failures.push(`FAILED: ${name}\n${output.slice(-3_000)}`);
};

async function buildAndLoad({ app, stopsAt }) {
  const root = path.join(repo, "apps", app);
  const server = path.join(root, "dist/index.js");
  const probe = path.join(root, "dist/secondfire-catalog-probe.js");
  probes.push(probe, `${probe}.map`);
  const { entryPoints: _entry, ...probeOptions } = serverBuildOptions("", probe);
  await Promise.all([
    build(serverBuildOptions(path.join(root, "src/index.ts"), server)),
    build({ ...probeOptions, stdin: { contents: CATALOG_PROBE, resolveDir: repo } }),
  ]);
  for (const catalog of ["on", "off"]) {
    const env = { HOME: work, DATA_DIR: work, RAKAZO_LIVE_MODEL_CATALOG: catalog };
    const loaded = await start([server], root, env);
    check(`${app} loads, catalog ${catalog}`, loaded.output.includes(stopsAt), loaded.output);
    const probed = await start([probe], root, env);
    check(
      `${app} reads its verification keys from dist, catalog ${catalog}`,
      probed.output.includes("catalog ready"),
      probed.output,
    );
  }
}

async function startInFull({ app, ready }, databaseUrl, preload) {
  const root = path.join(repo, "apps", app);
  for (const catalog of ["on", "off"]) {
    const origin = `http://127.0.0.1:${await freePort()}`;
    const placeholder = (name) => `placeholder-${name}-longer-than-32-characters`;
    const env = {
      HOME: work,
      DATA_DIR: work,
      DATABASE_URL: databaseUrl,
      RAKAZO_LIVE_MODEL_CATALOG: catalog,
      ANALYTICS_PROVIDER: "none",
      SANDBOX_PROVIDER: "fake",
      AGENT_RUNTIME: "pi",
      BETTER_AUTH_SECRET: placeholder("auth-secret"),
      ENCRYPTION_KEY: placeholder("encryption-key"),
      SANDBOX_SUPERVISOR_TOKEN: placeholder("supervisor-token"),
      SCREEN_PROXY_SECRET: placeholder("screen-secret"),
      BETTER_AUTH_URL: origin,
      WEB_ORIGIN: origin,
      API_HOST: "127.0.0.1",
      API_PORT: String(await freePort()),
    };
    let stopping = false;
    const result = await start(
      ["--import", preload, "dist/index.js"],
      root,
      env,
      (output, child) => {
        if (stopping || !output.includes(ready)) return;
        if (catalog === "on" && !output.includes(NPM_ASKED)) return;
        stopping = true;
        child.kill("SIGTERM");
      },
    );
    check(
      `${app} starts and stops in full, catalog ${catalog}`,
      stopping && result.code === 0 && result.output.includes(NPM_ASKED) === (catalog === "on"),
      `exit ${result.code}\n${result.output}`,
    );
  }
}

try {
  await Promise.all(SERVERS.map(buildAndLoad));
  if (!databaseUrl) {
    console.log("SKIPPED: the full start of both servers, because CI_POSTGRES_URL is not set");
  } else if (failures.length === 0) {
    const preload = path.join(work, "offline.mjs");
    await writeFile(preload, OFFLINE_PRELOAD);
    const migrate = path.join(repo, "apps/api/dist/cli/migrate-database.js");
    await build(
      serverBuildOptions(path.join(repo, "apps/api/src/cli/migrate-database.ts"), migrate),
    );
    const migrated = await start([migrate], repo, { HOME: work, DATABASE_URL: databaseUrl });
    assert.equal(migrated.code, 0, migrated.output);
    await Promise.all(SERVERS.map((server) => startInFull(server, databaseUrl, preload)));
  }
  assert.equal(failures.length, 0, failures.join("\n\n"));
} finally {
  await Promise.all([
    rm(work, { recursive: true, force: true }),
    ...probes.map((file) => rm(file, { force: true })),
    ...createdFolders.map((folder) => rm(folder, { recursive: true, force: true })),
  ]);
}
