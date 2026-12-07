import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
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
  it("enforces named grants and refuses a timer-triggered tool call before execution", async () => {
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
      ],
    });
    const dataDir = await mkdtemp(join(tmpdir(), "koala-pilot-app-"));
    const suffix = randomUUID();
    let stop: (() => Promise<void>) | undefined;
    try {
      vi.stubEnv("KOALA_PILOT", "1");
      vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "local");
      vi.stubEnv("RAKAZO_LOCAL_MODELS", "cedro,olmo");
      vi.stubEnv("RAKAZO_LOCAL_MODELS_URL", model.baseUrl);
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
      for (const [person, role, space] of [
        [owner, "owner", inside],
        [member, "member", inside],
        [guest, "guest", outside],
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
          update: { role },
          create: {
            id: `${person.user.id}-${space.id}`,
            userId: person.user.id,
            spaceId: space.id,
            organizationId: org.id,
            role,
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
      async function createBot(name: string) {
        const response = await app.app.request("/rpc/bots/create", {
          method: "POST",
          headers: headers(member.cookie),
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
      expect((await link(guest.cookie)).status).toBe(403);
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

      async function send(id: string) {
        const response = await app.app.request("/rpc/threads/send", {
          method: "POST",
          headers: headers(member.cookie),
          body: JSON.stringify({ json: { botId: id, text: "Prova il modello." } }),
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
      model.assertComplete();
      expect(model.requests).toHaveLength(3);
      await db.organization.delete({ where: { id: org.id } });
    } finally {
      try {
        await stop?.();
      } finally {
        await model.close();
        await rm(dataDir, { recursive: true, force: true });
      }
    }
  }, 45_000);
});
