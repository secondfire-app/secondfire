import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { chromium, expect } from "@playwright/test";
import { createKoalaGateway } from "@rakazo/koala-pilot/gateway";
import { startModelEmulator } from "../model-emulator.js";

const [dir, screenshots, phase] = process.argv.slice(2);
assert(dir && screenshots && phase && /^[a-z0-9-]+$/.test(phase));
const screenshotDir = resolve(screenshots);
const [apiPort, webPort] = readFileSync(join(dir, "ports"), "utf8").trim().split(" ");
const [inside, outside] = readFileSync(join(dir, "spaces"), "utf8").trim().split(" ");
assert(apiPort && webPort && inside && outside);
const origin = `http://127.0.0.1:${webPort}`;
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const db = process.env.DATABASE_MIGRATION_URL ?? "";
assert(db.startsWith("postgresql://pilot_owner@127.0.0.1:"));
const sql = (query: string, value: string) =>
  execFileSync("psql", [db, "-XAt", "-v", "ON_ERROR_STOP=1", "-v", `value=${value}`], {
    input: query,
    encoding: "utf8",
  }).trim();
const botInput = (name: string) => ({
  name,
  title: "",
  description: "",
  instructions: "",
  notifyOnFinish: false,
});
const reserved = "Bilancio riservato Acero.txt";
const diagnostic = "Il modello va concesso alla persona e al suo agente.";
const newsTitle = "Scadenze di Studio Acero";

const model = await startModelEmulator({
  modelId: "cedro",
  apiKey: "fixture-model-key",
  steps: [
    {
      expect: ({ tools }) => assert(tools?.some(({ function: tool }) => tool.name === "read_news")),
      response: { type: "tool", id: "fixture-news", name: "read_news", arguments: {} },
    },
    {
      expect: ({ messages }) =>
        assert(JSON.stringify(messages.filter(({ role }) => role === "tool")).includes(newsTitle)),
      response: { type: "text", text: "Ho letto le novità di Studio Acero." },
    },
  ],
});
const configuredModel = (id: string, label: string) => ({
  label,
  provider: "local",
  method: "consumption" as const,
  upstream: model.baseUrl,
  upstreamModel: id,
  token: "fixture-model-key",
});
const models = { cedro: configuredModel("cedro", "Cedro"), olmo: configuredModel("olmo", "Olmo") };
const gatewayToken = "fixture-gateway-key";
const gateway = createKoalaGateway({
  token: gatewayToken,
  models,
  allowedProviders: new Set(["local"]),
  record: () => {},
});
const gatewayServer = serve({ fetch: gateway.fetch, hostname: "127.0.0.1", port: 0 });
if (!gatewayServer.listening)
  await new Promise<void>((ready) => gatewayServer.once("listening", ready));
const address = gatewayServer.address();
assert(address && typeof address !== "string");
const children: ReturnType<typeof spawn>[] = [];
function start(command: string, args: string[], cwd: string, env = process.env) {
  const child = spawn(command, args, { cwd, env, stdio: "inherit" });
  children.push(child);
  return child;
}
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  start("node_modules/.bin/tsx", ["src/index.ts"], "apps/api", {
    ...process.env,
    RAKAZO_LOCAL_MODELS_URL: `http://127.0.0.1:${address.port}/v1`,
    RAKAZO_LOCAL_MODELS_API_KEY: gatewayToken,
    KOALA_GATEWAY_MODELS: JSON.stringify(models),
    KOALA_JOHNNY_ENABLED: "true",
    KOALA_JOHNNY_REVIEWER_USER_ID: sql(
      "SELECT id FROM \"user\" WHERE email = :'value';",
      "johnny@example.test",
    ),
  });
  await expect
    .poll(async () => (await fetch(`${apiOrigin}/ready`).catch(() => null))?.status, {
      timeout: 30_000,
    })
    .toBe(200);
  start(
    "node_modules/.bin/vite",
    ["--host", "127.0.0.1", "--port", webPort, "--strictPort"],
    "apps/web",
  );
  await expect
    .poll(async () => (await fetch(origin).catch(() => null))?.status, {
      timeout: 30_000,
    })
    .toBe(200);
  browser = await chromium.launch({ executablePath: process.env.KOALA_CHROMIUM });
  const sessionBrowser = browser;
  async function signIn(name: string) {
    const context = await sessionBrowser.newContext();
    const response = await context.request.post(`${origin}/api/auth/sign-in/email`, {
      headers: { origin },
      data: { email: `${name}@example.test`, password: "pilot-fixture-password" },
    });
    assert.equal(response.status(), 200, await response.text());
    return { context, user: (await response.json()).user };
  }
  const owner = await signIn("nora");
  const admin = await signIn("lia");
  const member = await signIn("ada");
  const guest = await signIn("ivo");
  const consultant = await signIn("elena");
  const johnny = await signIn("johnny");

  type Subject = Awaited<ReturnType<typeof signIn>>;
  async function request(
    subject: Subject,
    path: string,
    method: string,
    data: unknown,
    status: number,
    space: string,
  ) {
    const response = await subject.context.request.fetch(origin + path, {
      method,
      headers: { origin, "x-rakazo-space-id": space },
      data,
    });
    const body = await response.text();
    assert.equal(response.status(), status, `${method} ${path} ${body}`);
    return body && status < 400 ? JSON.parse(body) : undefined;
  }
  const api = (
    subject: Subject,
    path: string,
    method = "GET",
    data?: unknown,
    status = 200,
    space = inside,
  ) => request(subject, `/api/koala-pilot/${path}`, method, data, status, space);
  const rpc = async (
    subject: Subject,
    path: string,
    json?: unknown,
    status = 200,
    space = inside,
  ) => (await request(subject, `/rpc/${path}`, "POST", { json }, status, space))?.json;

  const health = await (await fetch(`${apiOrigin}/internal/health`)).json();
  assert.equal(health.analytics, false);
  assert.equal(health.messaging, false);
  assert.equal(health.partnerProgram, false);
  assert.deepEqual(health.integrations, []);
  for (const service of ["cloudAgent", "billing", "email"]) assert.equal(health[service], null);
  const auth = await (await fetch(`${origin}/api/auth/capabilities`)).json();
  assert.equal(auth.billing, false);
  assert.deepEqual((await api(owner, "workspace")).access, { manage: true, member: true });
  assert.deepEqual((await api(admin, "workspace")).access, { manage: true, member: true });
  assert.deepEqual((await api(member, "workspace")).access, { manage: false, member: true });
  assert.deepEqual((await api(guest, "workspace", "GET", undefined, 200, outside)).access, {
    manage: false,
    member: false,
  });

  const cedro = await rpc(member, "bots/create", botInput("Cedro"));
  const olmo = await rpc(member, "bots/create", botInput("Olmo"));
  await expect
    .poll(() =>
      sql(
        `SELECT count(*) FROM runs WHERE "botId" = :'value' AND trigger = 'created'
        AND status IN ('queued', 'running');`,
        cedro.id,
      ),
    )
    .toBe("0");
  await api(owner, "model-grants", "POST", {
    modelId: "cedro",
    personId: member.user.id,
    botId: cedro.id,
  });
  assert.deepEqual(
    (await api(member, `models?botId=${cedro.id}`)).models.map(({ id }: { id: string }) => id),
    ["cedro"],
  );
  assert.deepEqual((await api(member, `models?botId=${olmo.id}`)).models, []);
  await rpc(
    member,
    "bots/update",
    { botId: cedro.id, modelProvider: "local", modelId: "olmo" },
    400,
  );
  assert.equal(
    (
      await rpc(member, "bots/update", {
        botId: cedro.id,
        modelProvider: "local",
        modelId: "cedro",
      })
    ).modelId,
    "cedro",
  );

  async function checkRun(botId: string, status: string, artifactIds?: string[]) {
    const { runId } = await rpc(member, "threads/send", {
      botId,
      text: "Leggi le novità di Studio Acero.",
      artifactIds,
    });
    await expect
      .poll(() => sql("SELECT status FROM runs WHERE id = :'value';", runId), {
        timeout: 15_000,
      })
      .toBe(status);
  }
  await checkRun(olmo.id, "failed");
  assert.equal(model.requests.length, 0);
  await checkRun(cedro.id, "completed");
  const upload = await rpc(member, "artifacts/create", {
    botId: cedro.id,
    name: reserved,
    mimeType: "text/plain",
    contentBase64: Buffer.from("Bilancio inventato. Solo per uso interno.").toString("base64"),
  });
  await api(member, `documents/${upload.id}`, "PUT", { level: "riservato" });
  await checkRun(cedro.id, "failed", [upload.id]);
  assert.equal(model.requests.length, 2);
  model.assertComplete();
  await api(member, `documents/${upload.id}`, "PUT", { level: "privato" });
  console.log(
    "INSIEME Modelli e servizi: due rifiuti prima dell'invio, Cedro legge Novità, servizi dell'autore spenti.",
  );

  const project = await api(
    member,
    "projects",
    "POST",
    { name: "Acero", client: "Studio Acero" },
    201,
  );
  const practice = await api(
    member,
    "chats",
    "POST",
    {
      name: "Pratica Acero",
      projectId: project.id,
      practice: true,
    },
    201,
  );
  await api(member, `chats/${practice.id}/invites`, "POST", { email: consultant.user.email }, 204);
  await api(consultant, `chats/${practice.id}/accept-invite`, "POST", {}, 204);
  await api(
    member,
    "sources",
    "POST",
    {
      name: reserved,
      chatId: practice.id,
      body: "Solo azienda.",
      level: "riservato",
    },
    403,
  );
  const message = await api(
    member,
    `chats/${practice.id}/messages`,
    "POST",
    {
      body: "Le scadenze di Acero sono pronte.",
    },
    201,
  );
  const reply = "Ho ricevuto le scadenze di Acero.";
  await api(
    consultant,
    `chats/${practice.id}/messages`,
    "POST",
    { body: reply, replyTo: message.id },
    201,
  );
  await api(guest, `chats/${practice.id}/messages`, "GET", undefined, 404);

  await api(admin, `agents/${cedro.id}/role`, "PUT", { role: "Coordinatore" });
  const team = await api(
    admin,
    "teams",
    "POST",
    { name: "Squadra Acero", leaderId: cedro.id, agents: [cedro.id, olmo.id] },
    201,
  );
  const room = await api(
    member,
    "chats",
    "POST",
    { name: "Scadenze interne", teamId: team.id },
    201,
  );
  assert.equal(
    (await api(admin, "teams")).teams.find(({ id }: { id: string }) => id === team.id)?.leaderId,
    cedro.id,
  );
  await api(consultant, `chats/${room.id}/messages`, "GET", undefined, 404);

  const sheet = await api(
    member,
    "memory/entries",
    "POST",
    {
      kind: "sheet",
      title: "Calendario Acero",
      body: "I promemoria partono il lunedì.",
    },
    201,
  );
  const search = { query: "Calendario Acero" };
  assert(
    (await api(member, "memory/ask", "POST", search)).sources.some(
      ({ id }: { id: string }) => id === sheet.revisionId,
    ),
  );
  assert.deepEqual((await api(consultant, "memory/ask", "POST", search)).sources, []);
  assert.deepEqual((await api(owner, "memory/ask", "POST", search, 200, outside)).sources, []);
  console.log(
    "INSIEME Spazi, pratica, squadra e memoria: commercialista isolata, Riservato respinto, memoria accessibile nello spazio interno.",
  );

  const bridgeDir = join(dir, "bridge");
  mkdirSync(bridgeDir, { mode: 0o700 });
  const orca = join(bridgeDir, "orca");
  const delivery = join(bridgeDir, "consegna");
  writeFileSync(orca, '#!/bin/sh\nprintf "%s\\n" "$6" > "$KOALA_FIXTURE_DELIVERY"\n', {
    mode: 0o700,
  });
  const cookie = (await johnny.context.cookies())
    .map(({ name, value }) => `${name}=${value}`)
    .join("; ");
  assert(cookie);
  writeFileSync(join(bridgeDir, "sessione"), cookie, { mode: 0o600 });
  const bridgeEnv = {
    ...process.env,
    KOALA_JOHNNY_DIR: bridgeDir,
    KOALA_JOHNNY_NODE: process.execPath,
    KOALA_FIXTURE_DELIVERY: delivery,
  };
  const bridge = resolve("packages/koala-pilot/johnny-bridge");
  // The bridge uses the public web origin for its authenticated requests.
  writeFileSync(
    join(bridgeDir, "config.json"),
    JSON.stringify({ origin, spaceId: inside, terminal: "regia-finta", orca }),
  );
  start(process.execPath, [join(bridge, "ponte.mjs")], ".", bridgeEnv);
  await api(
    member,
    `chats/${room.id}/messages`,
    "POST",
    { body: "@Johnny, puoi spiegare il rifiuto inventato?" },
    201,
  );
  await expect
    .poll(
      () => {
        try {
          return readFileSync(delivery, "utf8");
        } catch {
          return "";
        }
      },
      { timeout: 15_000 },
    )
    .toContain("rifiuto inventato");
  const caseId = readFileSync(delivery, "utf8").match(/caso ([\w-]+)/)?.[1];
  assert(caseId);
  const johnnyStatus = () => api(member, "johnny/status", "POST", { kind: "room", id: room.id });
  await expect
    .poll(async () => (await johnnyStatus()).state?.phase, { timeout: 10_000 })
    .toBe("working");
  execFileSync(join(bridge, "johnny-rispondi.sh"), [caseId, diagnostic], { env: bridgeEnv });
  assert.equal((await johnnyStatus()).state, null);
  assert(
    (await api(member, `chats/${room.id}/messages`)).messages.some(
      ({ body }: { body: string }) => body === diagnostic,
    ),
  );
  console.log(
    "INSIEME Johnny: consegna, presa in carico e risposta in chat tramite i comandi della regia.",
  );

  mkdirSync(screenshotDir, { recursive: true });
  const finalRound = phase.startsWith("giro1-finale");
  const screenshotPrefix = phase.startsWith("giro1-") ? phase : `insieme-${phase}`;
  const sizes = [
    ["computer", { width: 1280, height: 900 }, "light"],
    ["telefono", { width: 390, height: 844 }, "dark"],
    ...(finalRound ? [["telefono", { width: 390, height: 844 }, "light"] as const] : []),
  ] as const;
  for (const [size, viewport, colorScheme] of sizes) {
    const context = await sessionBrowser.newContext({
      storageState: await owner.context.storageState(),
      viewport,
      colorScheme,
      locale: "it-IT",
      isMobile: size === "telefono",
      hasTouch: size === "telefono",
    });
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    async function open(path: string) {
      await page.goto(`${origin}/app/x/${path}`);
      await page.waitForFunction(
        (theme) => document.documentElement.dataset.theme === theme,
        colorScheme,
      );
    }
    async function capture(name: string) {
      await page.evaluate(() => document.fonts.ready);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        true,
      );
      assert.deepEqual(errors, []);
      await page.screenshot({
        path: join(screenshotDir, `${screenshotPrefix}-${name}-${size}-${colorScheme}.png`),
        animations: "disabled",
      });
    }
    await open("guida");
    await expect(page.getByText("Primi passi", { exact: true }).first()).toBeVisible({
      timeout: 60_000,
    });
    await capture("guida");
    await open("koala-models");
    const personalModels = page.getByRole("switch", { name: "Abbonamenti e chiavi personali" });
    await expect(personalModels).toBeChecked();
    await personalModels.click();
    await expect(personalModels).not.toBeChecked();
    assert.equal(
      (await api(owner, "workspace", "GET", undefined, 200, outside)).personalModels.enabled,
      false,
    );
    await personalModels.click();
    await expect(personalModels).toBeChecked();
    await capture("modelli-personali");
    await open("koala-news");
    await expect(page.getByText(newsTitle, { exact: true }).first()).toBeVisible();
    await capture("novita");
    await open("koala-aspetto");
    if (size === "computer" && finalRound) {
      const theme = page.getByRole("combobox", { name: "Tema" });
      await theme.click();
      await page.getByRole("option", { name: "Scuro", exact: true }).click();
      await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
      await page.reload();
      await expect(theme).toHaveText("Scuro");
      await theme.click();
      await page.getByRole("option", { name: "Sistema", exact: true }).click();
      await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
    }
    await page.getByRole("combobox", { name: "Naso" }).click();
    const nose = colorScheme === "light" ? "Largo" : "Lungo";
    await page.getByRole("option", { name: nose, exact: true }).click();
    await page.getByRole("button", { name: "Salva aspetto" }).click();
    await expect(page.getByText("Aspetto salvato.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("combobox", { name: "Naso" })).toHaveText(nose);
    await capture("aspetto");
    await open("koala-memoria");
    await page.getByRole("textbox", { name: "Chiedi alla memoria" }).fill(search.query);
    await page.getByRole("button", { name: "Cerca" }).click();
    await expect(page.getByText("Calendario Acero · Foglio", { exact: true })).toBeVisible();
    await capture("memoria");
    if (size === "telefono" && finalRound) {
      for (const [path, name, ready] of [
        ["koala-models", "modelli", "Nuova concessione"],
        ["koala-permissions", "livelli", "Livelli dei documenti"],
        ["koala-projects", "progetti", "Nuovo progetto"],
        ["koala-teams", "squadre", "Nuova squadra"],
      ] as const) {
        await open(path);
        await expect(page.getByText(ready, { exact: true })).toBeVisible();
        await capture(name);
      }
    }
    await open("koala-officina");
    await expect(page.getByRole("heading", { name: "Officina", exact: true })).toBeVisible();
    await capture("officina");
    await open(`koala-chats?pratica=${practice.id}`);
    await expect(page.getByText(reply, { exact: true })).toBeVisible();
    await capture("pratica");
    await context.close();
  }
  console.log(
    "INSIEME Chromium: Guida, Modelli aziendali, Novità, Aspetto persistente, Chiedi alla memoria e Officina.",
  );
} finally {
  await browser?.close();
  for (const child of children.reverse()) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await exited;
  }
  gatewayServer.close();
  await model.close();
}
