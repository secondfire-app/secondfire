import type { ChildProcess } from "node:child_process";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { asSystem, runAsTenant } from "@secondfire/db";
import { describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "../index.js";
import { startModelEmulator } from "../model-emulator.js";

const exec = promisify(execFile);
const enabled =
  (process.env.SECONDFIRE_PILOT_VERIFY ?? process.env.KOALA_PILOT_VERIFY) === "1" &&
  process.env.VERIFY_DATABASE === "1";

describe.skipIf(!enabled)("Johnny and Officina through the real application login", () => {
  it("delivers and answers cases through the bridge scripts, within the chat boundaries", async () => {
    const dir = await mkdtemp(join(tmpdir(), "koala-johnny-fixture-"));
    const output = join(dir, "regia.txt");
    const bridgeLog = join(dir, "bridge.txt");
    const release = join(dir, "libera-consegna");
    await writeFile(output, "");
    await writeFile(bridgeLog, "");
    const model = await startModelEmulator({
      modelId: "cedro",
      steps: [
        {
          expect: (request) =>
            expect(request.tools?.map(({ function: tool }) => tool.name)).toContain("call_johnny"),
          response: {
            type: "tool",
            id: "fake-call",
            name: "call_johnny",
            arguments: { problem: "rifiuto" },
          },
        },
        {
          expect: (request) =>
            expect(JSON.stringify(request.messages.at(-1))).toContain("ricevuto"),
          response: { type: "text", text: "Ho chiesto una diagnosi." },
        },
        {
          expect: (request) =>
            expect(JSON.stringify(request.messages)).toContain(
              "appunti di assistenza di questa chat",
            ),
          response: { type: "text", text: "Procedura di prova imparata." },
        },
        {
          expect: (request) =>
            expect(JSON.stringify(request.messages)).toContain("Dominio Fittizio"),
          response: {
            type: "tool",
            id: "fake-call-with-source",
            name: "call_johnny",
            arguments: { problem: "errore" },
          },
        },
        {
          expect: (request) =>
            expect(JSON.stringify(request.messages.at(-1))).toContain("ricevuto"),
          response: { type: "text", text: "Ho chiesto un secondo controllo." },
        },
        {
          expect: (request) =>
            expect(
              JSON.stringify(request.messages.filter(({ role }) => role === "system")),
            ).not.toContain("Verifica il caso con fonte"),
          response: { type: "text", text: "La fonte richiede una conferma." },
        },
        {
          expect: (request) =>
            expect(
              JSON.stringify(request.messages.filter(({ role }) => role === "system")),
            ).toContain("Verifica il caso con fonte"),
          response: { type: "error", status: 400, message: "Falso errore del tavolo" },
        },
        {
          expect: (request) =>
            expect(request.tools?.map(({ function: tool }) => tool.name)).toContain("call_johnny"),
          response: {
            type: "tool",
            id: "fake-call-before-memory",
            name: "call_johnny",
            arguments: { problem: "funzione_non_disponibile" },
          },
        },
        {
          expect: (request) =>
            expect(request.tools?.map(({ function: tool }) => tool.name)).toContain(
              "cerca_memoria",
            ),
          response: {
            type: "tool",
            id: "fake-memory-after-call",
            name: "cerca_memoria",
            arguments: { domanda: "collaudo" },
          },
        },
        {
          expect: (request) =>
            expect(JSON.stringify(request.messages)).toContain("fake-memory-after-call"),
          response: { type: "text", text: "Ho controllato anche la memoria." },
        },
        {
          expect(request) {
            expect(JSON.stringify(request.messages)).toContain("La diagnosi di prova è pronta.");
            expect(request.tools?.map(({ function: tool }) => tool.name)).not.toContain(
              "call_johnny",
            );
          },
          response: { type: "text", text: "Ho ricevuto la diagnosi." },
        },
      ],
    });
    let handle: ((request: Request) => Promise<Response>) | undefined;
    const server = createServer(async (req, res) => {
      const abort = new AbortController();
      res.once("close", () => abort.abort());
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const response = await handle!(
          new Request(`http://${req.headers.host}${req.url}`, {
            method: req.method,
            headers: req.headers as Record<string, string>,
            body: chunks.length ? Buffer.concat(chunks) : undefined,
            signal: abort.signal,
          }),
        );
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.flushHeaders();
        if (response.body) {
          const reader = response.body.getReader();
          const cancel = () => {
            void reader.cancel();
          };
          abort.signal.addEventListener("abort", cancel, { once: true });
          try {
            for (;;) {
              const next = await reader.read();
              if (next.done) break;
              res.write(next.value);
            }
          } finally {
            abort.signal.removeEventListener("abort", cancel);
            reader.releaseLock();
          }
        }
        res.end();
      } catch {
        res.destroy();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    let stop: (() => Promise<void>) | undefined;
    let bridge: ChildProcess | undefined;
    let bridgeExited: Promise<unknown> | undefined;
    try {
      vi.stubEnv("KOALA_PILOT", "1");
      vi.stubEnv("KOALA_JOHNNY_ENABLED", "true");
      vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "local");
      vi.stubEnv("RAKAZO_LOCAL_MODELS", "cedro");
      vi.stubEnv("RAKAZO_LOCAL_MODELS_URL", model.baseUrl);
      vi.stubEnv("CONTENT_ENCRYPTION", "on");
      const { createApp } = await import("@secondfire/api/app");
      const app = await createApp({
        databaseUrl: process.env.DATABASE_URL!,
        realtimeDatabaseUrl: process.env.DATABASE_URL!,
        authUrl: origin,
        webOrigin: origin,
        dataDir: dir,
        agentRuntime: "pi",
        sandboxProvider: "fake",
        contextStrategy: "current",
        wakeupDriver: "memory",
        signupsEnabled: "true",
        encryptionKey: "koala-johnny-fixture-key",
      });
      stop = app.stop;
      handle = async (request) => app.app.request(request);
      const db = asSystem(app.prisma);
      const [login] = await db.$queryRaw<{ restricted: boolean }[]>`
        SELECT NOT (rolsuper OR rolbypassrls) AND pg_has_role(session_user, 'rakazo_app', 'member')
          AS restricted FROM pg_roles WHERE rolname = session_user
      `;
      expect(login?.restricted).toBe(true);

      const orgId = randomUUID();
      const organization = await db.organization.create({
        data: { id: orgId, slug: `acero-${orgId}`, name: "Studio Acero", createdAt: new Date() },
      });
      const space = await db.space.create({
        data: {
          id: randomUUID(),
          organizationId: organization.id,
          name: "Officina Acero",
          isDefault: true,
        },
      });
      async function person(name: string, role?: "owner" | "member" | "guest") {
        const email = `${name.toLowerCase()}-${orgId}@example.test`;
        const response = await app.app.request("/api/auth/sign-up/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin },
          body: JSON.stringify({ email, password: "pilot-johnny-fixture", name }),
        });
        expect(response.status, await response.clone().text()).toBe(200);
        const user = await db.user.update({ where: { email }, data: { emailVerified: true } });
        if (role) {
          await db.member.create({
            data: {
              id: randomUUID(),
              userId: user.id,
              organizationId: orgId,
              createdAt: new Date(),
              role: role === "guest" ? "guest" : "member",
            },
          });
          const spaceRole = role === "owner" ? "member, owner" : "member";
          await db.spaceMember.upsert({
            where: { spaceId_userId: { spaceId: space.id, userId: user.id } },
            update: { role: spaceRole },
            create: {
              id: randomUUID(),
              spaceId: space.id,
              organizationId: orgId,
              userId: user.id,
              createdAt: new Date(),
              role: spaceRole,
            },
          });
        }
        return { user, cookie: sessionCookieHeader(response) };
      }

      const admin = await person("Carla", "owner");
      const johnny = await person("Johnny", "member");
      const ada = await person("Ada", "member");
      const bea = await person("Bea", "member");
      const ivo = await person("Ivo", "guest");
      const elena = await person("Elena");
      vi.stubEnv("KOALA_JOHNNY_REVIEWER_USER_ID", johnny.user.id);
      async function api(
        route: string,
        subject: typeof ada,
        expected: number,
        input?: unknown,
        method = "POST",
        requestSpaceId = space.id,
      ) {
        const rpc = route.startsWith("/rpc/");
        const path = rpc ? route : `/api/secondfire/${route}`;
        const response = await app.app.request(path, {
          method,
          headers: {
            origin,
            cookie: subject.cookie,
            "content-type": "application/json",
            "x-rakazo-space-id": requestSpaceId,
          },
          body: input === undefined ? undefined : JSON.stringify(rpc ? { json: input } : input),
        });
        const body = await response.text();
        expect(response.status, `${method} ${route} ${body}`).toBe(expected);
        if (!body || expected >= 400) return undefined;
        const parsed = JSON.parse(body);
        return rpc ? parsed.json : parsed;
      }

      const createBot = (name: string) =>
        api("/rpc/bots/create", ada, 200, {
          name,
          title: "",
          description: "",
          instructions: "",
          notifyOnFinish: false,
        });
      const bot = await createBot("Cedro");
      const native = await api("/rpc/threads/head", ada, 200, { botId: bot.id });
      await api("/rpc/threads/send", ada, 200, {
        botId: bot.id,
        text: "@Johnny, puoi spiegare il rifiuto inventato?",
        clientNonce: "fixture-mention",
      });
      const {
        messages: [first],
      } = await api("/rpc/threads/get", ada, 200, { botId: bot.id });
      await api("/rpc/threads/send", ada, 200, {
        botId: bot.id,
        text: "@Johnny, puoi spiegare il rifiuto inventato?",
        clientNonce: "fixture-mention",
      });
      const status = (subject = ada) =>
        api("johnny/status", subject, 200, { kind: "native", id: native.threadId });
      expect(await status()).toMatchObject({ state: { phase: "offline" } });
      await api("johnny/status", ivo, 404, { kind: "native", id: native.threadId });
      expect(await api("johnny/settings", ada, 200, undefined, "GET")).toMatchObject({
        enabled: false,
      });

      const project = await api("projects", admin, 201, { name: "Decorso Acero" });
      const practice = await api("chats", admin, 201, {
        name: "Pratica Acero",
        practice: true,
        projectId: project.id,
      });
      await api(`chats/${practice.id}/invites`, admin, 204, { email: elena.user.email });
      await api(`chats/${practice.id}/accept-invite`, elena, 204, {});
      const foreign = await api("chats", ada, 201, { name: "Stanza Betulla" });
      await api(`chats/${foreign.id}/messages`, elena, 404, { body: "@Johnny, leggi Betulla." });
      await api(`chats/${foreign.id}/messages`, ivo, 404, { body: "@Johnny, leggi Betulla." });
      await api(`chats/${practice.id}/messages`, elena, 201, {
        body: "@Johnny, invito inventato.",
      });
      await api(`chats/${practice.id}/invites`, admin, 204, { email: elena.user.email }, "DELETE");
      const assertOrdinaryRoutesClosed = async () => {
        await api("chats", johnny, 404, undefined, "GET");
        await api(`chats/${practice.id}/messages`, johnny, 404, undefined, "GET");
        await api(`chats/${foreign.id}/messages`, johnny, 404, undefined, "GET");
        await api("/rpc/threads/get", johnny, 404, { botId: bot.id });
      };
      await assertOrdinaryRoutesClosed();
      await api("/rpc/secondfireJohnny/delivered", ada, 404, { id: randomUUID() });
      await api("/rpc/secondfireJohnny/readChat", johnny, 404, { chatId: native.threadId });
      await api("johnny/settings", ada, 403, { enabled: true }, "PUT");
      const readCases = (userId: string) =>
        runAsTenant(
          { spaceId: space.id, userId },
          () => app.prisma.$queryRaw`SELECT id FROM secondfire_johnny_cases`,
        );
      expect(await readCases(ivo.user.id)).toEqual([]);
      expect(await readCases(elena.user.id)).toEqual([]);
      await expect(
        runAsTenant(
          { spaceId: space.id, userId: ivo.user.id },
          () =>
            app.prisma.$executeRaw`INSERT INTO secondfire_johnny_settings (space_id, review_enabled)
          VALUES (${space.id}, true)`,
        ),
      ).rejects.toThrow(/row-level security/i);

      const table = await api("johnny/tables", admin, 201, {
        name: "Banco Acero",
        people: [ada.user.id],
        botId: bot.id,
      });
      await api(`chats/${table.id}/messages`, ada, 403, { body: "Non ho confermato." });
      await api(`johnny/tables/${table.id}/ack`, ada, 200, {});
      await api(`chats/${table.id}/messages`, ada, 201, {
        body: "Messaggio seguito, senza menzione.",
      });
      expect(await api(`johnny/tables/${table.id}`, ada, 200, undefined, "GET")).toMatchObject({
        acknowledged: true,
        messages: [{ body: "Messaggio seguito, senza menzione." }],
      });
      expect((await api("johnny/tables", ada, 200, undefined, "GET")).tables).toEqual([table]);
      await api(`johnny/tables/${table.id}`, elena, 401, undefined, "GET");

      // Use the shipping bridge and shell commands with a fixture-only config and a fake Orca.
      const orca = join(dir, "orca");
      await writeFile(
        orca,
        `#!/bin/sh
printf '%s\\n' "$6" >> "${output}"
case "$6" in
  *"rifiuto inventato"*) while [ ! -f "${release}" ]; do sleep 0.1; done ;;
esac
`,
        { mode: 0o700 },
      );
      await writeFile(
        join(dir, "config.json"),
        JSON.stringify({ origin, spaceId: space.id, terminal: "fake-regia", orca }),
      );
      await writeFile(join(dir, "sessione"), johnny.cookie, { mode: 0o600 });
      const env = { ...process.env, KOALA_JOHNNY_DIR: dir, KOALA_JOHNNY_NODE: process.execPath };
      const scripts = new URL("../../../secondfire/johnny-bridge/", import.meta.url);
      const script = (name: string) => new URL(name, scripts).pathname;
      bridge = spawn(process.execPath, [script("ponte.mjs")], {
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      bridge.stdout?.on("data", (chunk) => {
        void writeFile(bridgeLog, chunk, { flag: "a" });
      });
      bridge.stderr?.on("data", (chunk) => {
        void writeFile(bridgeLog, chunk, { flag: "a" });
      });
      bridgeExited = new Promise((resolve) => bridge!.once("exit", resolve));
      await expect
        .poll(() => readFile(output, "utf8"), { timeout: 8000 })
        .toContain("rifiuto inventato");
      expect(await status()).toMatchObject({ state: { phase: "received" } });
      await writeFile(release, "");
      await expect
        .poll(() => readFile(output, "utf8"), { timeout: 8000 })
        .toContain("Messaggio seguito, senza menzione.");
      const handoffs = await readFile(output, "utf8");
      expect(handoffs).not.toContain("invito inventato");
      expect(handoffs.match(/rifiuto inventato/g)).toHaveLength(1);
      const caseId = handoffs
        .split("\n")
        .find((line) => line.includes("rifiuto inventato"))
        ?.match(/ · case ([\w-]+) · /)?.[1];
      expect(caseId).toBeTruthy();
      await expect
        .poll(async () => (await status()).state?.phase, { timeout: 8000 })
        .toBe("working");
      await exec(script("johnny-stato.sh"), [caseId!, "Controllo il messaggio."], { env });
      expect(await status()).toMatchObject({ state: { note: "Controllo il messaggio." } });
      await exec(script("johnny-rispondi.sh"), [caseId!, "Controlla i permessi di Cedro."], {
        env,
      });
      expect(await status()).toMatchObject({ state: null });
      expect(await api("/rpc/threads/get", ada, 200, { botId: bot.id })).toMatchObject({
        messages: expect.arrayContaining([
          expect.objectContaining({
            blocks: [{ kind: "text", text: "Controlla i permessi di Cedro." }],
          }),
        ]),
      });

      const file = await api("/rpc/artifacts/create", ada, 200, {
        botId: bot.id,
        name: "foglio-fittizio.txt",
        mimeType: "text/plain",
        contentBase64: Buffer.from("Contenuto fittizio del file.").toString("base64"),
      });
      const withReferences = {
        botId: bot.id,
        text: "@Johnny, controlla il testo con riferimenti.",
        clientNonce: "fixture-mention-with-references",
        artifactIds: [file.id],
        replyQuotes: [
          { messageId: first.id, text: "rifiuto inventato", comment: "Commento riservato." },
        ],
      };
      const sent = await api("/rpc/threads/send", ada, 200, withReferences);
      expect(sent).toMatchObject({ personCallOnly: true, runIds: [] });
      expect(await api("/rpc/threads/send", ada, 200, withReferences)).toEqual(sent);
      expect(await api("/rpc/threads/get", ada, 200, { botId: bot.id })).toMatchObject({
        messages: expect.arrayContaining([
          expect.objectContaining({
            seq: sent.seq,
            replyQuotes: [expect.objectContaining({ messageId: first.id })],
            blocks: expect.arrayContaining([expect.objectContaining({ kind: "file" })]),
          }),
        ]),
      });
      await expect
        .poll(() => readFile(output, "utf8"), { timeout: 8000 })
        .toContain("controlla il testo con riferimenti.");
      const referencedCase = await readFile(output, "utf8");
      expect(referencedCase).not.toContain("Commento riservato.");
      expect(referencedCase).not.toContain("foglio-fittizio.txt");
      expect(referencedCase.match(/controlla il testo con riferimenti/g)).toHaveLength(1);

      await api("johnny/settings", admin, 200, { enabled: true }, "PUT");
      await api("/rpc/secondfireJohnny/readChat", admin, 404, { chatId: native.threadId });
      const otherSpace = await db.space.create({
        data: { id: randomUUID(), organizationId: orgId, name: "Studio Ferro" },
      });
      await db.spaceMember.create({
        data: {
          id: randomUUID(),
          userId: admin.user.id,
          organizationId: orgId,
          spaceId: otherSpace.id,
          createdAt: new Date(),
          role: "member, owner",
        },
      });
      const otherRoom = await api(
        "chats",
        admin,
        201,
        { name: "Stanza Ferro" },
        "POST",
        otherSpace.id,
      );
      await api("/rpc/secondfireJohnny/readChat", johnny, 404, { chatId: otherRoom.id });
      await api(
        "/rpc/secondfireJohnny/readChat",
        johnny,
        404,
        { chatId: otherRoom.id },
        "POST",
        otherSpace.id,
      );
      const shared = await api("chats", ada, 201, {
        name: "Verbale Casse",
        people: [bea.user.id, johnny.user.id],
      });
      await api("johnny/follow", ada, 200, { kind: "room", id: shared.id, enabled: true }, "PUT");
      await api(`chats/${shared.id}/messages`, bea, 201, { body: "Verbale ricevuto dalla regia." });
      await expect
        .poll(() => readFile(output, "utf8"), { timeout: 8000 })
        .toContain("Verbale ricevuto dalla regia.");
      await api(`chats/${shared.id}/people/${johnny.user.id}`, ada, 204, undefined, "DELETE");
      expect(await api("johnny/status", bea, 200, { kind: "room", id: shared.id })).toMatchObject({
        followed: false,
      });
      await api("/rpc/secondfireJohnny/write", johnny, 404, {
        chatId: shared.id,
        text: "Dopo la revoca.",
      });
      await exec(script("johnny-scrivi.sh"), ["--quiet", table.id, "Avviso di prova al tavolo."], {
        env,
      });
      const read = await exec(script("johnny-leggi.sh"), [table.id], { env });
      expect(read.stdout).toContain("Messaggio seguito, senza menzione.");
      expect(read.stdout).toContain("Avviso di prova al tavolo.");
      await assertOrdinaryRoutesClosed();
      const privateRead = await exec(script("johnny-leggi.sh"), [native.threadId], { env });
      expect(privateRead.stdout).toContain("rifiuto inventato");
      expect(await status()).toMatchObject({ reviewEnabled: true });
      expect(
        await api("johnny/status", admin, 200, { kind: "room", id: practice.id }),
      ).toMatchObject({ reviewEnabled: false });
      await api("/rpc/secondfireJohnny/readChat", johnny, 404, { chatId: practice.id });
      const otherBot = await createBot("Olmo");
      const group = await api("/rpc/groups/create", ada, 200, {
        name: "Collaudo errori Acero",
        botIds: [bot.id, otherBot.id],
      });
      const groupThread = await api("/rpc/threads/head", ada, 200, { groupId: group.id });
      const followGroup = (enabled: boolean) =>
        api(
          "johnny/follow",
          ada,
          200,
          { kind: "native", id: groupThread.threadId, enabled },
          "PUT",
        );
      await followGroup(true);
      const followed = await api("/rpc/threads/send", ada, 200, {
        groupId: group.id,
        text: "Messaggio del gruppo seguito.",
        clientNonce: "fixture-followed",
      });
      expect(followed).toMatchObject({ personCallOnly: true, runIds: [] });
      await expect
        .poll(() => readFile(output, "utf8"), { timeout: 8000 })
        .toContain("Messaggio del gruppo seguito.");
      async function failedRun(threadId: string) {
        const scope = {
          threadId,
          spaceId: space.id,
          userId: ada.user.id,
          botId: bot.id,
          status: "failed",
        };
        const task = await db.task.create({ data: { ...scope, prompt: "Errore finto." } });
        return db.run.create({
          data: { ...scope, taskId: task.id, trigger: "user", error: "Errore di prova." },
        });
      }
      const visibleFailure = await failedRun(groupThread.threadId);
      const privateFailure = await failedRun(native.threadId);
      const report = await api("/rpc/secondfireJohnny/reviewDay", johnny, 200, { hours: 1 });
      expect(report.ids).toEqual([visibleFailure.id]);
      expect(report.ids).not.toContain(privateFailure.id);
      await api("johnny/check", admin, 200, {});
      await expect
        .poll(
          async () =>
            (await api("johnny/settings", admin, 200, undefined, "GET")).lastCheck?.status,
          { timeout: 8000 },
        )
        .toBe("done");
      expect(await readFile(output, "utf8")).toContain("turni falliti: 1");
      expect((await api("/rpc/secondfireJohnny/reviewDay", johnny, 200, {})).ids).toEqual([]);
      await followGroup(false);
      await api("/rpc/secondfireJohnny/write", johnny, 404, {
        chatId: groupThread.threadId,
        text: "Dopo la revoca.",
      });

      await api("model-grants", admin, 200, {
        modelId: "cedro",
        personId: ada.user.id,
        botId: bot.id,
      });
      const ask = (
        expected = 201,
        sourceVersions: string[] = [],
        requestId = randomUUID(),
        id = table.id,
      ) =>
        api(`chats/${id}/answers`, ada, expected, {
          requestId,
          question: "Aiutami con un rifiuto del pilota.",
          botId: bot.id,
          modelId: "cedro",
          sourceVersions,
        });
      await ask();
      await expect
        .poll(() => readFile(output, "utf8"), { timeout: 8000 })
        .toContain("from agent Cedro");
      const agentCase = (await readFile(output, "utf8"))
        .split("\n")
        .find((line) => line.includes("from agent Cedro"))
        ?.match(/ · case ([\w-]+) · /)?.[1];
      expect(agentCase).toBeTruthy();
      await exec(
        script("johnny-rispondi.sh"),
        [agentCase!, "Verifica la concessione nominativa."],
        { env },
      );
      await ask();
      const source = await api("sources", ada, 201, {
        chatId: table.id,
        name: "Documento di prova",
        body: "Il dominio di prova è Dominio Fittizio.",
      });
      await ask(201, [source.id]);
      await expect
        .poll(() => readFile(output, "utf8"), { timeout: 8000 })
        .toContain("L’agente segnala un errore.");
      const pendingCase = (await readFile(output, "utf8"))
        .split("\n")
        .find((line) => line.includes("L’agente segnala un errore."))
        ?.match(/ · case ([\w-]+) · /)?.[1];
      expect(pendingCase).toBeTruthy();
      expect(await readFile(output, "utf8")).not.toContain("Dominio Fittizio");
      await exec(script("johnny-rispondi.sh"), [pendingCase!, "Verifica il caso con fonte."], {
        env,
      });
      expect(await api(`johnny/tables/${table.id}`, ada, 200, undefined, "GET")).toMatchObject({
        lessons: [expect.objectContaining({ id: pendingCase })],
      });
      await api(`johnny/lessons/${pendingCase}/approve`, johnny, 404, {});
      await ask();
      await api(`johnny/lessons/${pendingCase}/approve`, ada, 200, {});
      const failureId = randomUUID();
      await ask(500, [], failureId);
      expect((await api("/rpc/secondfireJohnny/reviewDay", johnny, 200, {})).ids).toEqual([
        failureId,
      ]);
      const toolTable = await api("johnny/tables", admin, 201, {
        name: "Banco Ferro",
        people: [ada.user.id],
        botId: bot.id,
      });
      await api(`johnny/tables/${toolTable.id}/ack`, ada, 200, {});
      await ask(201, [], randomUUID(), toolTable.id);
      await expect
        .poll(() => readFile(output, "utf8"), { timeout: 8000 })
        .toContain("L’agente segnala una funzione indisponibile.");
      const toolCase = (await readFile(output, "utf8"))
        .split("\n")
        .find((line) => line.includes("L’agente segnala una funzione indisponibile."))
        ?.match(/ · case ([\w-]+) · /)?.[1];
      expect(toolCase).toBeTruthy();
      await exec(script("johnny-rispondi.sh"), [toolCase!, "Controlla lo strumento."], { env });
      expect(await api(`johnny/tables/${toolTable.id}`, ada, 200, undefined, "GET")).toMatchObject({
        lessons: [expect.objectContaining({ id: toolCase })],
      });
      await api("/rpc/threads/send", ada, 200, {
        botId: bot.id,
        text: "@Johnny, controlla il caso del modello.",
        clientNonce: "fixture-johnny-wake",
      });
      const [wakeCase] = await db.$queryRaw<{ id: string }[]>`
        SELECT id FROM secondfire_johnny_cases
        WHERE thread_id = ${native.threadId} AND closed_at IS NULL AND kind = 'mention'
        ORDER BY created_at DESC LIMIT 1
      `;
      const answerInput = { id: wakeCase!.id, text: "La diagnosi di prova è pronta." };
      const wake = await api("/rpc/secondfireJohnny/answer", johnny, 200, answerInput);
      expect(wake).toMatchObject({ woke: true });
      expect(await api("/rpc/secondfireJohnny/answer", johnny, 200, answerInput)).toEqual(wake);
      await expect
        .poll(
          async () => {
            const [run] = await db.run.findMany({ where: { sourceMessageId: wake.messageId } });
            return run?.status;
          },
          { timeout: 8000 },
        )
        .toBe("completed");
      expect(await db.run.findMany({ where: { sourceMessageId: wake.messageId } })).toMatchObject([
        { userId: ada.user.id, modelId: "cedro" },
      ]);
      expect(
        await db.auditEvent.findFirst({
          where: { spaceId: space.id, actorId: johnny.user.id, action: "secondfire.model_call" },
        }),
      ).toMatchObject({ metadata: expect.objectContaining({ purpose: "risposta a Johnny" }) });
      model.assertComplete();

      await api("johnny/settings", admin, 200, { enabled: false }, "PUT");
      await assertOrdinaryRoutesClosed();
      await api("/rpc/secondfireJohnny/readChat", johnny, 404, { chatId: native.threadId });
      const audit = await db.$queryRaw<{ action: string; userId: string; targetId: string }[]>`
        SELECT action, "actorId" AS "userId", "targetId" FROM audit_events
        WHERE "spaceId" = ${space.id} AND action LIKE 'secondfire.johnny.%'`;
      expect(audit).toEqual(
        expect.arrayContaining([
          {
            action: "secondfire.johnny.review_settings",
            userId: admin.user.id,
            targetId: space.id,
          },
          {
            action: "secondfire.johnny.read_chat",
            userId: johnny.user.id,
            targetId: native.threadId,
          },
        ]),
      );
    } finally {
      vi.unstubAllEnvs();
      await writeFile(release, "");
      bridge?.kill();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await bridgeExited;
      await stop?.();
      await model.close();
      await rm(dir, { recursive: true, force: true });
    }
  }, 45_000);
});
