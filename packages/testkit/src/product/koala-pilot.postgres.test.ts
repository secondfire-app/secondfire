import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { routineWakeupJob } from "@rakazo/adapter-kit";
import { asSystem, runAsTenant } from "@rakazo/db";
import { canUsePilotModel } from "@rakazo/koala-pilot/model-grants";
import { describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "../index.js";
import { startModelEmulator } from "../model-emulator.js";

const origin = "http://127.0.0.1:5173";
const enabled = process.env.KOALA_PILOT_VERIFY === "1" && process.env.VERIFY_DATABASE === "1";

describe.skipIf(!enabled)("Koala pilot on a migrated database with the application login", () => {
  it("enforces roles, grants, classification, document delivery and scoped keys", async () => {
    const model = await startModelEmulator({
      modelId: "cedro",
      steps: [
        { expect: () => {}, response: { type: "text", text: "Risposta di prova." } },
        {
          expect: () => {},
          response: {
            type: "tool",
            id: "fake-fetch",
            name: "web_fetch",
            arguments: { url: "http://127.0.0.1:1/forbidden" },
          },
        },
        {
          expect(request) {
            expect(JSON.stringify(request.messages)).toContain("Questo strumento è bloccato");
          },
          response: { type: "text", text: "Richiesta bloccata." },
        },
        { expect: () => {}, response: { type: "text", text: "Lavoro di prova completato." } },
      ],
    });
    const received: string[] = [];
    const receiver = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      received.push(Buffer.concat(chunks).toString());
      response.writeHead(204).end();
    });
    await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
    const destination = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/ricezione`;
    const dataDir = await mkdtemp(join(tmpdir(), "koala-pilot-app-"));
    const suffix = randomUUID();
    let stop: (() => Promise<void>) | undefined;
    try {
      vi.stubEnv("KOALA_PILOT", "1");
      vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "local");
      vi.stubEnv("RAKAZO_LOCAL_MODELS", "cedro,olmo");
      vi.stubEnv("RAKAZO_LOCAL_MODELS_URL", model.baseUrl);
      vi.stubEnv("KOALA_PILOT_DELIVERY_URLS", `${destination},${destination}/seconda`);
      vi.stubEnv("RAKAZO_ADMIN_EMAILS", `lia-${suffix}@example.test`);
      vi.stubEnv("PI_DEFAULT_PROVIDER", "local");
      vi.stubEnv("PI_DEFAULT_MODEL", "cedro");
      vi.stubEnv("PI_DEFAULT_CREDENTIALS", "host");
      const { createApp } = await import("@rakazo/api/app");
      const app = await createApp({
        databaseUrl: process.env.DATABASE_URL!,
        realtimeDatabaseUrl: process.env.DATABASE_URL!,
        authUrl: origin,
        webOrigin: origin,
        dataDir,
        agentRuntime: "pi",
        sandboxProvider: "fake",
        contextStrategy: "current",
        wakeupDriver: "memory",
        signupsEnabled: "true",
        encryptionKey: "koala-pilot-fixture-key",
      });
      stop = app.stop;
      const db = asSystem(app.prisma);
      const [login] = await db.$queryRaw<{ restricted: boolean }[]>`
        SELECT NOT (rolsuper OR rolbypassrls) AND pg_has_role(session_user, 'rakazo_app', 'member')
          AS restricted FROM pg_roles WHERE rolname = session_user
      `;
      expect(login?.restricted).toBe(true);

      async function signUp(name: string) {
        const email = `${name.toLowerCase()}-${suffix}@example.test`;
        const response = await app.app.request("/api/auth/sign-up/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin },
          body: JSON.stringify({ email, password: "pilot-fixture-password", name }),
        });
        expect(response.status, await response.clone().text()).toBe(200);
        return {
          cookie: sessionCookieHeader(response),
          user: await db.user.findUniqueOrThrow({ where: { email } }),
        };
      }
      const owner = await signUp("Nora");
      const member = await signUp("Ada");
      const guest = await signUp("Ivo");
      const admin = await signUp("Lia");
      const orgOwner = await signUp("Ugo");
      await db.user.update({ where: { id: admin.user.id }, data: { emailVerified: true } });

      const org = await db.organization.create({
        data: { id: suffix, slug: `acero-${suffix}`, name: "Studio Acero", createdAt: new Date() },
      });
      const inside = await db.space.create({
        data: {
          id: `internal-${suffix}`,
          organizationId: org.id,
          name: "Ufficio",
          isDefault: true,
        },
      });
      const outside = await db.space.create({
        data: { id: `guest-${suffix}`, organizationId: org.id, name: "Sportello" },
      });
      for (const [person, role, spaceRole, space] of [
        [owner, "member", "member, owner", inside],
        [orgOwner, "owner", "member", inside],
        [admin, "admin", "member", inside],
        [member, "member", "member", inside],
        [guest, "guest", "member", outside],
        [guest, "guest", "member", inside],
      ] as const) {
        await db.member.upsert({
          where: { organizationId_userId: { userId: person.user.id, organizationId: org.id } },
          update: { role },
          create: {
            id: `${person.user.id}-${suffix}`,
            userId: person.user.id,
            organizationId: org.id,
            role,
            createdAt: new Date(),
          },
        });
        await db.spaceMember.upsert({
          where: { spaceId_userId: { spaceId: space.id, userId: person.user.id } },
          update: { role: spaceRole },
          create: {
            id: `${person.user.id}-${space.id}`,
            userId: person.user.id,
            spaceId: space.id,
            organizationId: org.id,
            role: spaceRole,
            createdAt: new Date(),
          },
        });
      }
      const headers = (cookie: string, spaceId = inside.id) => ({
        "content-type": "application/json",
        "x-rakazo-space-id": spaceId,
        cookie,
        origin,
      });
      async function createBot(name: string, cookie = member.cookie, spaceId = inside.id) {
        const response = await app.app.request("/rpc/bots/create", {
          method: "POST",
          headers: headers(cookie, spaceId),
          body: JSON.stringify({
            json: { name, title: "", description: "", instructions: "", notifyOnFinish: false },
          }),
        });
        expect(response.status, await response.clone().text()).toBe(200);
        const {
          json: { id },
        } = (await response.json()) as { json: { id: string } };
        return id;
      }
      const botId = await createBot("Cedro");
      const otherBot = await createBot("Olmo");
      const guestBot = await createBot("Sportello", guest.cookie, outside.id);
      const link = (cookie: string, personId = member.user.id) =>
        app.app.request("/api/koala-pilot/model-grants", {
          method: "POST",
          headers: headers(cookie),
          body: JSON.stringify({ modelId: "cedro", personId, botId }),
        });

      const personalConnection = await app.app.request("/rpc/models/connect", {
        method: "POST",
        headers: headers(member.cookie),
        body: JSON.stringify({ json: { provider: "local", modelId: "cedro", apiKey: "fake-key" } }),
      });
      expect(personalConnection.status).toBe(403);
      expect((await link("")).status).toBe(401);
      expect([401, 403]).toContain((await link(guest.cookie)).status);
      expect((await link(orgOwner.cookie)).status).toBe(403);
      const adminLink = await link(admin.cookie);
      expect(adminLink.status, await adminLink.clone().text()).toBe(200);
      expect((await link(member.cookie)).status).toBe(403);
      expect((await link(owner.cookie, guest.user.id)).status).toBe(403);
      await app.awaitIdle?.();
      const linked = await link(owner.cookie);
      expect(linked.status, await linked.clone().text()).toBe(200);

      const tenant = { userId: member.user.id, spaceId: inside.id };
      const use = (overrides = {}) =>
        canUsePilotModel(app.prisma, { ...tenant, botId, modelId: "cedro", ...overrides });
      expect(await use()).toBe(true);
      expect(await use({ botId: otherBot })).toBe(false);
      expect(await use({ modelId: "olmo" })).toBe(false);
      expect(await use({ userId: owner.user.id })).toBe(false);
      expect(await use({ userId: guest.user.id, spaceId: outside.id })).toBe(false);
      const rows = (scope: typeof tenant) =>
        runAsTenant(
          scope,
          () =>
            app.prisma.$queryRaw<
              Array<{ model_id: string }>
            >`SELECT model_id FROM koala_pilot_models`,
        );
      expect(await rows(tenant)).toEqual([{ model_id: "cedro" }]);
      expect(await rows({ userId: admin.user.id, spaceId: inside.id })).toEqual([
        { model_id: "cedro" },
      ]);
      expect(await rows({ userId: orgOwner.user.id, spaceId: inside.id })).toEqual([]);
      const rpc = (name: string, cookie: string, input: unknown, spaceId = inside.id) =>
        app.app.request(`/rpc/${name}`, {
          method: "POST",
          headers: headers(cookie, spaceId),
          body: JSON.stringify({ json: input }),
        });
      for (const [route, input] of [
        ["models/probeOpenAiCompatible", { baseUrl: model.baseUrl, apiKey: "fake-key" }],
        ["models/probeCatalog", { provider: "anthropic", apiKey: "fake-key" }],
        ["models/beginOAuth", { provider: "openai-codex" }],
      ] as const) {
        const refused = await rpc(route, member.cookie, input);
        expect(refused.status, await refused.clone().text()).toBe(403);
      }
      const refusedDeployment = await rpc("models/deployment/update", admin.cookie, {
        provider: "anthropic",
        modelId: "cedro",
        apiKey: "fake-key",
      });
      expect(refusedDeployment.status, await refusedDeployment.clone().text()).toBe(403);
      expect(await refusedDeployment.json()).toMatchObject({
        json: { code: "KOALA_MODEL_GRANT_REFUSED" },
      });
      const cannotPromote = await rpc("organizations/members/setRole", orgOwner.cookie, {
        organizationId: org.id,
        userId: guest.user.id,
        role: "admin",
      });
      expect(cannotPromote.status).toBe(404);
      await expect(
        runAsTenant(
          { spaceId: inside.id, userId: orgOwner.user.id },
          () =>
            app.prisma.$executeRaw`UPDATE member SET role = 'admin'
            WHERE "organizationId" = ${org.id} AND "userId" = ${guest.user.id}`,
        ),
      ).rejects.toThrow("An invited guest cannot become an administrator");
      const companyChat = await rpc("threads/head", guest.cookie, { botId });
      expect(companyChat.status).toBe(401);
      const assignedChat = await rpc("threads/head", guest.cookie, { botId: guestBot }, outside.id);
      expect(assignedChat.status, await assignedChat.clone().text()).toBe(200);
      expect(await rows({ userId: guest.user.id, spaceId: outside.id })).toEqual([]);
      expect(await rows({ userId: guest.user.id, spaceId: inside.id })).toEqual([]);
      await expect(
        runAsTenant(
          tenant,
          () => app.prisma.$executeRaw`
        INSERT INTO koala_pilot_agents VALUES (${inside.id}, 'cedro', ${otherBot})
      `,
        ),
      ).rejects.toThrow(/row-level security/);

      const koala = (route: string, method: string, cookie: string, input?: unknown) =>
        app.app.request(`/api/koala-pilot/${route}`, {
          method,
          headers: headers(cookie),
          ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        });
      async function upload(name: string) {
        const response = await app.app.request(
          `/api/artifacts?botId=${botId}&mimeType=text%2Fplain`,
          {
            method: "POST",
            headers: {
              ...headers(member.cookie),
              "content-type": "application/octet-stream",
              "x-rakazo-file-name": name,
            },
            body: `Contenuto inventato di ${name}`,
          },
        );
        expect(response.status, await response.clone().text()).toBe(200);
        return ((await response.json()) as { id: string }).id;
      }
      const publicFile = await upload("volantino.txt");
      const privateFile = await upload("appunti.txt");
      const reservedFile = await upload("bilancio.txt");
      for (const [id, level] of [
        [publicFile, "pubblico"],
        [reservedFile, "riservato"],
      ]) {
        const result = await koala(`documents/${id}`, "PUT", member.cookie, { level });
        expect(result.status, await result.clone().text()).toBe(200);
      }
      expect(await (await koala(`documents/${privateFile}`, "GET", member.cookie)).json()).toEqual({
        level: "privato",
      });
      expect(
        (await koala("model-levels/riservato", "PUT", admin.cookie, { blocked: true })).status,
      ).toBe(200);

      async function send(id: string, artifactIds?: string[]) {
        const response = await app.app.request("/rpc/threads/send", {
          method: "POST",
          headers: headers(member.cookie),
          body: JSON.stringify({ json: { botId: id, text: "Prova il modello.", artifactIds } }),
        });
        expect(response.status, await response.clone().text()).toBe(200);
        return ((await response.json()) as { json: { runId: string } }).json.runId;
      }
      const rejected = await send(otherBot);
      await expect
        .poll(async () => (await db.run.findUnique({ where: { id: rejected } }))?.status, {
          timeout: 8000,
        })
        .toBe("failed");
      expect(model.requests).toHaveLength(0);

      const classified = await send(botId, [publicFile, reservedFile]);
      await expect
        .poll(async () => (await db.run.findUnique({ where: { id: classified } }))?.status)
        .toBe("failed");
      expect(model.requests).toHaveLength(0);
      expect(
        await db.auditEvent.findFirst({ where: { runId: classified, action: "koala.model_call" } }),
      ).toMatchObject({ outcome: "denied", metadata: { level: "riservato" } });
      expect(
        (await koala("model-levels/riservato", "PUT", admin.cookie, { blocked: false })).status,
      ).toBe(200);
      const accepted = await send(botId);
      await expect
        .poll(async () => (await db.run.findUnique({ where: { id: accepted } }))?.status, {
          timeout: 8000,
        })
        .toBe("completed");
      expect(model.requests).toHaveLength(1);

      const due = new Date(Date.now() - 1000);
      const routine = await db.routine.create({
        data: {
          ...tenant,
          botId,
          name: "Verifica invio",
          prompt: "Prova a consultare il sito vietato.",
          crons: ["0 8 * * *"],
          active: true,
          notify: false,
          nextRunAt: due,
        },
      });
      await app.jobs.enqueue(routineWakeupJob(routine.id, due));
      await expect
        .poll(
          async () =>
            (
              await db.run.findFirst({
                where: { routineId: routine.id, trigger: "routine" },
              })
            )?.status,
        )
        .toBe("completed");
      expect(model.requests).toHaveLength(3);

      const watch = await db.routine.create({
        data: {
          ...tenant,
          botId,
          name: "Controllo prima del turno",
          prompt: "Leggi la fonte.",
          crons: ["0 8 * * *"],
          active: true,
          notify: false,
          nextRunAt: due,
          watch: { kind: "http", url: destination, everyMinutes: 10 },
        },
      });
      await app.jobs.enqueue(routineWakeupJob(watch.id, due));
      await expect
        .poll(async () => (await db.routine.findUnique({ where: { id: watch.id } }))?.active)
        .toBe(false);
      expect(await db.run.count({ where: { routineId: watch.id } })).toBe(0);
      expect(received).toEqual([]);

      const scoped = (userId: string, spaceId: string) =>
        runAsTenant({ userId, spaceId }, async () => ({
          agents: await app.prisma.bot.count({ where: { id: { in: [botId, guestBot] } } }),
          messages: await app.prisma.message.count({ where: { thread: { botId } } }),
          files: await app.prisma.artifact.count({ where: { id: reservedFile } }),
          attempts: await app.prisma.attempt.count({ where: { runId: accepted } }),
        }));
      expect(await scoped(member.user.id, inside.id)).toMatchObject({
        agents: 1,
        files: 1,
        attempts: 1,
      });
      expect(await scoped(guest.user.id, inside.id)).toEqual({
        agents: 0,
        messages: 0,
        files: 0,
        attempts: 0,
      });
      expect(await scoped(guest.user.id, outside.id)).toEqual({
        agents: 1,
        messages: 0,
        files: 0,
        attempts: 0,
      });

      const deliver = (
        artifactId: string,
        target = destination,
        requestId: string = randomUUID(),
      ) =>
        koala("deliveries", "POST", member.cookie, { artifactId, destination: target, requestId });
      expect((await deliver(reservedFile)).status).toBe(403);
      expect((await deliver(publicFile, `${destination}/vietata`)).status).toBe(403);
      const publicCard = await deliver(publicFile);
      expect(publicCard.status, await publicCard.clone().text()).toBe(202);
      const card = (await publicCard.json()) as { id: string; choices: string[] };
      expect(card.choices).toEqual(["once", "target", "kind"]);
      const approve = (id: string, choice: string) =>
        koala(`deliveries/${id}/approve`, "POST", member.cookie, { choice });
      expect(received).toEqual([]);
      expect(await (await approve(card.id, "target")).json()).toMatchObject({ status: "sent" });
      expect((await approve(card.id, "once")).status).toBe(409);
      expect((await deliver(publicFile)).status).toBe(200);
      expect(await (await deliver(publicFile, destination, card.id)).json()).toMatchObject({
        status: "sent",
      });
      const privateCard = await deliver(privateFile);
      expect(privateCard.status, await privateCard.clone().text()).toBe(202);
      const once = (await privateCard.json()) as typeof card;
      expect(once.choices).toEqual(["once"]);
      expect((await approve(once.id, "kind")).status).toBe(403);
      expect(await (await approve(once.id, "once")).json()).toMatchObject({ status: "sent" });
      const secondCard = await deliver(publicFile, `${destination}/seconda`);
      expect(secondCard.status, await secondCard.clone().text()).toBe(202);
      const second = (await secondCard.json()) as typeof card;
      expect(await (await approve(second.id, "kind")).json()).toMatchObject({ status: "sent" });
      expect((await deliver(publicFile, `${destination}/seconda`)).status).toBe(200);
      expect(received).toEqual([
        "Contenuto inventato di volantino.txt",
        "Contenuto inventato di volantino.txt",
        "Contenuto inventato di appunti.txt",
        "Contenuto inventato di volantino.txt",
        "Contenuto inventato di volantino.txt",
      ]);

      const confirm = await app.app.request("/api/auth/confirm-identity", {
        method: "POST",
        headers: headers(member.cookie),
        body: JSON.stringify({ password: "pilot-fixture-password" }),
      });
      expect(confirm.status, await confirm.clone().text()).toBe(200);
      const createKey = (access: "read" | "work", expiresAt: string | null = null) =>
        koala("program-keys", "POST", member.cookie, { botId, access, expiresAt });
      expect((await createKey("read")).status).toBe(403);
      expect(
        (await koala("program-keys/settings", "PUT", owner.cookie, { membersCanCreate: true }))
          .status,
      ).toBe(200);
      const keyResponse = await createKey("read");
      expect(keyResponse.status, await keyResponse.clone().text()).toBe(201);
      const readKey = (await keyResponse.json()) as { id: string; key: string };
      const workKey = (await (
        await createKey("work", "2099-01-01T00:00:00Z")
      ).json()) as typeof readKey;
      const program = (route: string, key: string, body?: unknown) =>
        app.app.request(`/api/koala-pilot/program/${route}`, {
          method: body === undefined ? "GET" : "POST",
          headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      expect(await (await program("agent", readKey.key)).json()).toMatchObject({
        id: botId,
        name: "Cedro",
      });
      expect((await program("work", readKey.key, { text: "Lavoro di prova." })).status).toBe(403);
      expect(
        (await program("work", workKey.key, { text: "Lavoro di prova.", botId: otherBot })).status,
      ).toBe(400);
      const work = await program("work", workKey.key, { text: "Lavoro di prova." });
      expect(work.status, await work.clone().text()).toBe(202);
      const { runId } = (await work.json()) as { runId: string };
      await expect
        .poll(async () => (await db.run.findUnique({ where: { id: runId } }))?.status)
        .toBe("completed");
      expect(await (await koala("program-keys/notices", "GET", owner.cookie)).json()).toMatchObject(
        { notices: [{ targetId: botId }, { targetId: botId }] },
      );
      expect(
        await db.auditEvent.count({
          where: { spaceId: inside.id, action: "koala.program_access.used" },
        }),
      ).toBe(4);
      expect((await koala(`program-keys/${readKey.id}`, "DELETE", member.cookie)).status).toBe(204);
      expect((await program("agent", readKey.key)).status).toBe(401);
      await runAsTenant(
        tenant,
        () =>
          app.prisma.$executeRaw`
            UPDATE koala_program_keys SET expires_at = now() WHERE id = ${workKey.id}::uuid
          `,
      );
      expect((await program("agent", workKey.key)).status).toBe(401);
      model.assertComplete();
      await db.organization.delete({ where: { id: org.id } });
    } finally {
      try {
        await stop?.();
      } finally {
        await model.close();
        await new Promise<void>((resolve) => receiver.close(() => resolve()));
        await rm(dataDir, { recursive: true, force: true });
      }
    }
  }, 45_000);
});
