import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import type { AgentRuntime, AgentRuntimeEvent } from "@rakazo/adapter-kit";
import { routineWakeupJob } from "@rakazo/adapter-kit";
import { asSystem, runAsTenant } from "@rakazo/db";
import { pilotRuntimeWithPermissions } from "@rakazo/secondfire/data-levels";
import { createSecondfireGateway } from "@rakazo/secondfire/gateway";
import { createEntry, currentEntries, openEntries } from "@rakazo/secondfire/memory/entries";
import { canUsePilotModel, personalModelSettings } from "@rakazo/secondfire/model-grants";
import { guardedPilotRuntime, pilotModelFetch } from "@rakazo/secondfire/runtime";
import { describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "../index.js";
import type { ModelEmulatorRequest } from "../model-emulator.js";
import { startModelEmulator } from "../model-emulator.js";

const origin = "http://127.0.0.1:5173";
const enabled =
  (process.env.SECONDFIRE_PILOT_VERIFY ?? process.env.KOALA_PILOT_VERIFY) === "1" &&
  process.env.VERIFY_DATABASE === "1";

describe.skipIf(!enabled)("Koala pilot on a migrated database with the application login", () => {
  it("keeps the permissions and the practice boundaries on the real API", async () => {
    const memoryTools = (request: ModelEmulatorRequest) =>
      request.tools?.map((tool) => tool.function.name) ?? [];
    const lastTool = (request: ModelEmulatorRequest) => {
      const content = request.messages.filter((message) => message.role === "tool").at(-1)?.content;
      return typeof content === "string" ? content : JSON.stringify(content);
    };
    let practiceVersion = "";
    let otherVersion = "";
    let revokeDuringTurn: (() => Promise<void>) | undefined;
    const model = await startModelEmulator({
      modelId: "cedro",
      apiKey: "fake-oauth-access",
      steps: [
        {
          expect: (request) => {
            expect(memoryTools(request)).toContain("remember");
            expect(memoryTools(request)).not.toContain("cerca_memoria");
          },
          response: { type: "text", text: "Risposta di prova." },
        },
        {
          expect: () => {},
          response: {
            type: "tool",
            id: "fake-fetch",
            name: "web_fetch",
            arguments: { url: "https://example.test/page" },
          },
        },
        {
          expect(request) {
            expect(JSON.stringify(request.messages)).toContain("Hello from fake web");
          },
          response: { type: "text", text: "Richiesta bloccata." },
        },
        {
          expect: (request) => expect(memoryTools(request)).not.toContain("cerca_memoria"),
          response: { type: "text", text: "Lavoro di prova completato." },
        },
        {
          expect(request) {
            const wire = JSON.stringify(request.messages);
            expect(wire).not.toContain("Totale Acero 42");
            expect(wire).not.toContain("Segreto Betulla");
            expect(wire).not.toContain("Regola Ufficio");
            expect(wire).not.toContain("Regola cedro comune");
            expect(wire).not.toContain("Eccezione cedro Ada");
            expect(memoryTools(request)).toContain("cerca_memoria");
          },
          response: {
            type: "tool",
            id: "elena-search",
            name: "cerca_memoria",
            arguments: { domanda: "Totale Acero 42" },
          },
        },
        {
          expect(request) {
            const result = lastTool(request);
            expect(result).toContain("Riepilogo per Elena");
            expect(result).not.toContain("Invio Acero");
            expect(result).not.toContain("Bilancio del progetto");
          },
          response: () => ({
            type: "tool",
            id: "elena-open-other",
            name: "apri_fonte",
            arguments: { fonte: otherVersion },
          }),
        },
        {
          expect: (request) => expect(lastTool(request)).toContain("Fonte non disponibile."),
          response: () => ({
            type: "tool",
            id: "elena-open",
            name: "apri_fonte",
            arguments: { fonte: practiceVersion },
          }),
        },
        {
          expect: (request) => expect(lastTool(request)).toContain("Totale Acero 42"),
          response: { type: "text", text: "Il totale è 42 [1]." },
        },
        {
          expect: (request) => expect(memoryTools(request)).toContain("cerca_memoria"),
          response: {
            type: "tool",
            id: "elena-live-search",
            name: "cerca_memoria",
            arguments: { domanda: "Totale Acero 42" },
          },
        },
        {
          async expect(request) {
            expect(lastTool(request)).toContain("Riepilogo per Elena");
            expect(revokeDuringTurn).toBeDefined();
            await revokeDuringTurn?.();
          },
          response: () => ({
            type: "tool",
            id: "elena-live-open",
            name: "apri_fonte",
            arguments: { fonte: practiceVersion },
          }),
        },
        {
          expect(request) {
            const wire = JSON.stringify(request.messages);
            expect(wire).toContain("Regola Ufficio");
            expect(wire).not.toContain("Regola cedro comune");
            expect(wire).toContain("Promemoria condiviso");
            expect(wire).not.toContain("Totale Acero 42");
          },
          response: { type: "text", text: "Il promemoria è condiviso [1]." },
        },
        {
          expect(request) {
            const wire = JSON.stringify(request.messages);
            expect(wire).toContain("Olmo");
            expect(wire).toContain("Promemoria condiviso");
          },
          response: { type: "text", text: "Ho letto il promemoria [1]." },
        },
      ],
    });
    const spare = await startModelEmulator({
      modelId: "olmo",
      apiKey: "fake-api-key",
      steps: [
        {
          expect(request) {
            expect(JSON.stringify(request.messages)).toContain("Prova della riserva aziendale.");
          },
          response: { type: "text", text: "Riserva Olmo usata." },
          usage: { prompt_tokens: 31, completion_tokens: 7, total_tokens: 38 },
        },
        {
          expect(request) {
            expect(request).toMatchObject({ reasoning_effort: "high" });
            expect(JSON.stringify(request.messages)).toContain("image_url");
          },
          response: { type: "text", text: "Ho ricevuto la figura." },
        },
      ],
    });
    const connections = {
      cedro: {
        label: "Cedro Studio",
        provider: "openai-codex",
        method: "subscription" as const,
        location: "external" as const,
        upstream: model.baseUrl,
        upstreamModel: "cedro",
        token: "fake-oauth-access",
        backup: "olmo",
      },
      olmo: {
        label: "Olmo Studio",
        provider: "anthropic",
        method: "consumption" as const,
        location: "external" as const,
        upstream: spare.baseUrl,
        upstreamModel: "olmo",
        token: "fake-api-key",
      },
    };
    const gatewayReceipts: Array<{ model: string | null; method?: string; status: number }> = [];
    let forwarded = 0;
    const gateway = createSecondfireGateway({
      token: "gateway-fixture-token",
      models: connections,
      allowedProviders: new Set(["local", "openai-codex", "anthropic"]),
      record: (receipt) => gatewayReceipts.push(receipt),
      async transport(input, init) {
        forwarded += 1;
        if (
          typeof init?.body === "string" &&
          String(input).startsWith(model.baseUrl) &&
          init.body.includes("Prova della riserva aziendale.")
        )
          return Response.json({}, { status: 503 });
        return fetch(input, init);
      },
    });
    const gatewayServer = serve({ fetch: gateway.fetch, hostname: "127.0.0.1", port: 0 });
    if (!gatewayServer.listening)
      await new Promise<void>((resolve) => gatewayServer.once("listening", resolve));
    const gatewayBase = `http://127.0.0.1:${(gatewayServer.address() as AddressInfo).port}/v1`;
    const received: string[] = [];
    const outsideGatewayCalls: string[] = [];
    const receiver = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      if (
        request.url?.startsWith("/v1/audio/") ||
        request.url?.startsWith("/v1/images/") ||
        request.url === "/v1/models"
      ) {
        outsideGatewayCalls.push(request.url);
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ text: "Controlla la pratica Acero." }));
        return;
      }
      if (request.url === "/ricezione/redirect" || request.url === "/v1/chat/completions") {
        response.writeHead(302, { location: "/ricezione" }).end();
        return;
      }
      if (request.url === "/ricezione/fallita") {
        response.writeHead(503).end();
        return;
      }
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
      vi.stubEnv("KOALA_JOHNNY_ENABLED", undefined);
      vi.stubEnv("KOALA_PILOT_FAKE_FINGERPRINTS", "1");
      vi.stubEnv("CONTENT_ENCRYPTION", "on");
      vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "local,openai-codex,anthropic");
      vi.stubEnv("RAKAZO_LOCAL_MODELS", "cedro,olmo");
      vi.stubEnv("WEB_PROVIDER", "fake");
      vi.stubEnv("RAKAZO_LOCAL_MODELS_URL", gatewayBase);
      vi.stubEnv("RAKAZO_LOCAL_MODELS_API_KEY", "gateway-fixture-token");
      vi.stubEnv("RAKAZO_LOCAL_VISION_MODELS", "olmo");
      vi.stubEnv("RAKAZO_LOCAL_REASONING_MODELS", "olmo");
      vi.stubEnv("KOALA_GATEWAY_MODELS", JSON.stringify(connections));
      vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", "true");
      vi.stubEnv("MEDIA_GENERATION_PROVIDER", "disabled");
      vi.stubEnv("TELEPHONY_PROVIDER", undefined);
      vi.stubEnv("MEETING_PROVIDER", undefined);
      vi.stubEnv(
        "KOALA_PILOT_DELIVERY_URLS",
        `${destination},${destination}/seconda,${destination}/redirect,${destination}/fallita`,
      );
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
      const [dbRoles] = await db.$queryRaw<
        Array<{ app_restricted: boolean; fn_owner_nonsuper: boolean }>
      >`
        SELECT
          NOT (app.rolsuper OR app.rolbypassrls)
            AND pg_has_role(session_user, 'rakazo_app', 'member') AS app_restricted,
          NOT owner.rolsuper AND NOT owner.rolbypassrls AS fn_owner_nonsuper
        FROM pg_roles app
        JOIN pg_proc fn ON fn.proname = 'secondfire_pilot_erase_person_in_space'
        JOIN pg_roles owner ON owner.oid = fn.proowner
        WHERE app.rolname = session_user
      `;
      expect(dbRoles).toEqual({ app_restricted: true, fn_owner_nonsuper: true });
      await expect(
        db.$executeRaw`
          INSERT INTO secondfire_pilot_erasure_receipts (deleted_personal, anonymized_shared)
          VALUES (0, 0)
        `,
      ).rejects.toThrow(/row-level security/);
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
        app.app.request("/api/secondfire/model-grants", {
          method: "POST",
          headers: headers(cookie),
          body: JSON.stringify({ modelId: "cedro", personId, botId }),
        });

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
            >`SELECT model_id FROM secondfire_pilot_models`,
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
      const collection = await db.collection.create({
        data: { spaceId: outside.id, name: "Rubrica riservata", fields: [], views: [] },
      });
      await db.collectionRecord.create({
        data: { spaceId: outside.id, collectionId: collection.id, values: { title: "Ada" } },
      });
      const guestCollections = () =>
        runAsTenant({ spaceId: outside.id, userId: guest.user.id }, () =>
          Promise.all([
            app.prisma.collection.findMany({ where: { id: collection.id } }),
            app.prisma.collectionRecord.findMany({ where: { collectionId: collection.id } }),
          ]),
        );
      expect(await guestCollections()).toEqual([[], []]);

      vi.stubEnv("KOALA_DISABLED_WORKSPACE_APPS", "mail, calendar, collections");
      try {
        await db.user.update({
          where: { id: owner.user.id },
          data: { labs: ["mail", "calendar", "collections"] },
        });
        const labs = await rpc("me", owner.cookie, undefined);
        expect(await labs.json()).toMatchObject({
          json: { labs: [], labsAvailable: expect.arrayContaining(["board"]) },
        });
        for (const [route, input] of [
          ["mail/mailboxes", undefined],
          ["calendar/range", { from: "2026-12-01T00:00:00.000Z", to: "2026-12-02T00:00:00.000Z" }],
          ["collections/list", {}],
          ["preferences/update", { labToggle: { feature: "collections", enabled: true } }],
        ] as const) {
          expect((await rpc(route, owner.cookie, input)).status, route).toBe(404);
        }
      } finally {
        vi.stubEnv("KOALA_DISABLED_WORKSPACE_APPS", "");
        await db.user.update({ where: { id: owner.user.id }, data: { labs: [] } });
      }
      await db.user.update({
        where: { id: guest.user.id },
        data: { labs: ["calendar", "collections"] },
      });
      expect((await rpc("collections/list", guest.cookie, {}, outside.id)).status).toBe(403);
      expect(
        (
          await rpc(
            "calendar/range",
            guest.cookie,
            {
              from: "2026-12-01T00:00:00.000Z",
              to: "2026-12-02T00:00:00.000Z",
            },
            outside.id,
          )
        ).status,
      ).toBe(403);
      const catalog = await rpc("models/list", member.cookie, {});
      expect(catalog.status, await catalog.clone().text()).toBe(200);
      expect(await catalog.json()).toMatchObject({
        json: expect.arrayContaining([
          expect.objectContaining({ id: "cedro", label: "Cedro Studio" }),
        ]),
      });
      const avatar = await rpc("botAvatars/generation", member.cookie, {});
      expect(await avatar.json()).toMatchObject({
        json: { available: false, canCreateDesigner: false },
      });
      const designer = await rpc("botAvatars/createDesigner", member.cookie, {});
      expect(designer.status).toBe(400);
      const personalModels = (cookie: string, enabled: boolean) =>
        app.app.request("/api/secondfire/personal-models", {
          method: "PUT",
          headers: headers(cookie),
          body: JSON.stringify({ enabled }),
        });
      const personalAllowed = () =>
        runAsTenant(tenant, () => personalModelSettings(app.prisma, tenant));
      expect(await personalAllowed()).toMatchObject({ enabled: true });
      expect((await personalModels(owner.cookie, false)).status).toBe(403);
      expect((await personalModels(orgOwner.cookie, false)).status).toBe(204);
      expect(await personalAllowed()).toMatchObject({ enabled: false });
      expect((await personalModels(orgOwner.cookie, true)).status).toBe(204);
      expect(await personalAllowed()).toMatchObject({ enabled: true });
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
        INSERT INTO secondfire_pilot_agents VALUES (${inside.id}, 'cedro', ${otherBot})
      `,
        ),
      ).rejects.toThrow(/row-level security/);

      const secondfire = (
        route: string,
        method: string,
        cookie: string,
        input?: unknown,
        spaceId = inside.id,
      ) =>
        app.app.request(`/api/secondfire/${route}`, {
          method,
          headers: headers(cookie, spaceId),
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
        const result = await secondfire(`documents/${id}`, "PUT", member.cookie, { level });
        expect(result.status, await result.clone().text()).toBe(200);
      }
      expect(
        await (await secondfire(`documents/${privateFile}`, "GET", member.cookie)).json(),
      ).toEqual({
        level: "privato",
      });
      for (const [reader, canChangeLevel] of [
        [member, true],
        [admin, true],
        [orgOwner, false],
      ] as const) {
        const levels = await secondfire("levels-and-approvals", "GET", reader.cookie);
        expect(levels.status).toBe(200);
        expect(await levels.json()).toMatchObject({
          documents: expect.arrayContaining([
            expect.objectContaining({
              id: privateFile,
              name: "appunti.txt",
              level: "privato",
              canChangeLevel,
              canRequestDelivery: true,
            }),
            expect.objectContaining({
              id: reservedFile,
              level: "riservato",
              canRequestDelivery: false,
            }),
          ]),
        });
      }
      const refusedLevel = await secondfire(`documents/${privateFile}`, "PUT", orgOwner.cookie, {
        level: "pubblico",
      });
      expect(refusedLevel.status).toBe(403);
      const guestFile = await db.artifact.create({
        data: {
          spaceId: outside.id,
          userId: guest.user.id,
          name: "promemoria.txt",
          mimeType: "text/plain",
          size: 12,
          hash: "fake-hash",
          storageKey: "fake-storage-key",
        },
      });
      const guestLevels = await secondfire(
        "levels-and-approvals",
        "GET",
        guest.cookie,
        undefined,
        outside.id,
      );
      expect(guestLevels.status).toBe(200);
      expect(await guestLevels.json()).toMatchObject({
        documents: [{ id: guestFile.id, canChangeLevel: false, canRequestDelivery: false }],
      });
      const guestChange = await secondfire(
        `documents/${guestFile.id}`,
        "PUT",
        guest.cookie,
        { level: "pubblico" },
        outside.id,
      );
      expect(guestChange.status).toBe(403);
      await expect(
        runAsTenant(
          { spaceId: outside.id, userId: guest.user.id },
          () =>
            app.prisma.$executeRaw`
            INSERT INTO secondfire_document_levels (artifact_id, level)
            VALUES (${guestFile.id}, 'pubblico')
          `,
        ),
      ).rejects.toThrow('row-level security policy for table "secondfire_document_levels"');
      expect(
        (await secondfire("model-levels/riservato", "PUT", admin.cookie, { blocked: false }))
          .status,
      ).toBe(400);
      expect(
        (await secondfire("model-levels/pubblico", "PUT", admin.cookie, { blocked: true })).status,
      ).toBe(400);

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
        await db.auditEvent.findFirst({
          where: { runId: classified, action: "secondfire.model_call" },
        }),
      ).toMatchObject({ outcome: "denied", metadata: { level: "riservato" } });
      const restrictedRun = await db.run.findUniqueOrThrow({ where: { id: classified } });
      const personalCalls: string[] = [];
      const personalRuntime: AgentRuntime = {
        describe: () => {
          throw new Error("unexpected describe");
        },
        abort: async () => {},
        async *run(request) {
          personalCalls.push(request.model.id);
          yield { type: "text", text: "Risposta personale di prova." };
        },
      };
      const guardedPersonal = pilotRuntimeWithPermissions(app.prisma, personalRuntime);
      const tryPersonal = async (sourceMessageId?: string | null) => {
        const events: AgentRuntimeEvent[] = [];
        for await (const event of guardedPersonal.run(
          {
            botId,
            threadId: restrictedRun.threadId,
            runId: classified,
            sourceMessageId,
            model: { provider: "openai-codex", id: "sample", billing: "subscription" },
            prompt: "Prova con il modello personale.",
            instructions: "",
            history: [],
            tools: [],
          },
          {
            ...tenant,
            operationId: randomUUID(),
            traceId: randomUUID(),
            signal: new AbortController().signal,
          },
        ))
          events.push(event);
        return events;
      };
      await expect(tryPersonal(restrictedRun.sourceMessageId)).rejects.toMatchObject({
        code: "KOALA_PERMISSION_REFUSED",
      });
      expect(personalCalls).toEqual([]);
      expect((await personalModels(orgOwner.cookie, false)).status).toBe(204);
      await expect(tryPersonal()).rejects.toThrow("L’azienda ha disattivato i modelli personali.");
      expect((await personalModels(orgOwner.cookie, true)).status).toBe(204);
      await tryPersonal();
      expect(personalCalls).toEqual(["sample"]);

      expect(
        (await secondfire(`documents/${reservedFile}`, "PUT", member.cookie, { level: "privato" }))
          .status,
      ).toBe(200);
      const accepted = await send(botId);
      await expect
        .poll(async () => await db.run.findUnique({ where: { id: accepted } }), {
          timeout: 8000,
        })
        .toMatchObject({ status: "completed" });
      expect(model.requests).toHaveLength(1);

      const approveFixtureWeb = await rpc("approvalRules/set", member.cookie, {
        effect: "always_allow",
        matchKind: "site",
        matchValue: "example.test",
      });
      expect(approveFixtureWeb.status, await approveFixtureWeb.clone().text()).toBe(200);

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
          watch: { kind: "http", url: "https://example.test/page", everyMinutes: 10 },
        },
      });
      await app.jobs.enqueue(routineWakeupJob(watch.id, due));
      await expect
        .poll(async () => (await db.routine.findUnique({ where: { id: watch.id } }))?.nextRunAt)
        .not.toEqual(due);
      expect((await db.routine.findUnique({ where: { id: watch.id } }))?.active).toBe(true);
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
        secondfire("deliveries", "POST", member.cookie, {
          artifactId,
          destination: target,
          requestId,
        });
      expect(
        (
          await secondfire(`documents/${reservedFile}`, "PUT", member.cookie, {
            level: "riservato",
          })
        ).status,
      ).toBe(200);
      expect((await deliver(reservedFile)).status).toBe(403);
      expect(
        (await secondfire(`documents/${reservedFile}`, "PUT", member.cookie, { level: "privato" }))
          .status,
      ).toBe(200);
      expect((await deliver(publicFile, `${destination}/vietata`)).status).toBe(403);
      const publicCard = await deliver(publicFile);
      expect(publicCard.status, await publicCard.clone().text()).toBe(202);
      const card = (await publicCard.json()) as { id: string; choices: string[] };
      expect(card.choices).toEqual(["once", "target", "kind"]);
      const menu = async (cookie: string, spaceId = inside.id) => {
        const response = await secondfire("menu", "GET", cookie, undefined, spaceId);
        expect(response.status).toBe(200);
        return response.json();
      };
      expect(await menu(member.cookie)).toMatchObject({ pendingDeliveries: true });
      expect((await secondfire("menu", "GET", guest.cookie)).status).toBe(401);
      expect(await menu(guest.cookie, outside.id)).toMatchObject({ pendingDeliveries: false });
      expect(await menu(admin.cookie)).toMatchObject({ pendingDeliveries: false });
      const approve = (id: string, choice: string) =>
        secondfire(`deliveries/${id}/approve`, "POST", member.cookie, { choice });
      expect(received).toEqual([]);
      expect(await (await approve(card.id, "target")).json()).toMatchObject({ status: "sent" });
      expect(await menu(member.cookie)).toMatchObject({ pendingDeliveries: false });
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
      for (const [path, status] of [
        ["redirect", 500],
        ["fallita", 200],
      ] as const) {
        const target = `${destination}/${path}`;
        const rejectedDelivery = (await (await deliver(privateFile, target)).json()) as typeof card;
        const result = await approve(rejectedDelivery.id, "once");
        expect(result.status).toBe(status);
        expect(
          await (await deliver(privateFile, target, rejectedDelivery.id)).json(),
        ).toMatchObject({ status: "uncertain" });
        expect((await approve(rejectedDelivery.id, "once")).status).toBe(409);
      }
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
        secondfire("program-keys", "POST", member.cookie, { botId, access, expiresAt });
      expect((await createKey("read")).status).toBe(403);
      expect(
        (await secondfire("program-keys/settings", "PUT", owner.cookie, { membersCanCreate: true }))
          .status,
      ).toBe(200);
      const keyResponse = await createKey("read");
      expect(keyResponse.status, await keyResponse.clone().text()).toBe(201);
      const readKey = (await keyResponse.json()) as { id: string; key: string };
      const workKey = (await (
        await createKey("work", "2099-01-01T00:00:00Z")
      ).json()) as typeof readKey;
      const program = (route: string, key: string, body?: unknown) =>
        app.app.request(`/api/secondfire/program/${route}`, {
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
      expect(
        await (await secondfire("program-keys/notices", "GET", owner.cookie)).json(),
      ).toMatchObject({ notices: [{ targetId: botId }, { targetId: botId }] });
      expect(
        await db.auditEvent.count({
          where: { spaceId: inside.id, action: "secondfire.program_access.used" },
        }),
      ).toBe(4);
      const manageable = await secondfire("program-keys", "GET", owner.cookie);
      expect(await manageable.json()).toMatchObject({
        keys: expect.arrayContaining([
          { id: readKey.id, userId: member.user.id, botId, access: "read", expiresAt: null },
        ]),
      });
      expect(
        (await secondfire(`program-keys/${readKey.id}`, "DELETE", orgOwner.cookie)).status,
      ).toBe(404);
      expect((await secondfire(`program-keys/${readKey.id}`, "DELETE", owner.cookie)).status).toBe(
        204,
      );
      expect((await program("agent", readKey.key)).status).toBe(401);
      await runAsTenant(
        tenant,
        () =>
          app.prisma.$executeRaw`
            UPDATE secondfire_program_keys SET expires_at = now() WHERE id = ${workKey.id}::uuid
          `,
      );
      expect((await program("agent", workKey.key)).status).toBe(401);

      const consultant = await signUp("Elena");
      const json = async (
        route: string,
        method: string,
        cookie: string,
        status: number,
        input?: unknown,
      ) => {
        const response = await secondfire(route, method, cookie, input);
        const body = await response.text();
        expect(response.status, `${method} ${route} ${body}`).toBe(status);
        return body ? JSON.parse(body) : undefined;
      };
      const face = { ears: "alte", nose: "lungo", fur: "medio" };
      await db.user.updateMany({
        where: { id: { in: [owner.user.id, member.user.id] } },
        data: { name: "Account" },
      });
      expect(await json("model-grants", "GET", owner.cookie, 200)).toMatchObject({
        people: expect.arrayContaining(
          [owner, member].map(({ user }) => ({ id: user.id, name: `Account · ${user.email}` })),
        ),
        grants: expect.arrayContaining([
          expect.objectContaining({
            type: "person",
            id: member.user.id,
            name: `Account · ${member.user.email}`,
          }),
        ]),
      });
      await Promise.all(
        [owner, member].map(({ user }) =>
          db.user.update({ where: { id: user.id }, data: { name: user.name } }),
        ),
      );
      expect(await json("appearance", "GET", member.cookie, 200)).toEqual({
        theme: "system",
        agents: {},
        chatSend: "queue",
      });
      await Promise.all([
        json("appearance", "PUT", member.cookie, 200, { theme: "dark" }),
        json("appearance", "PUT", member.cookie, 200, { agentId: botId, appearance: face }),
      ]);
      expect(await json("appearance", "GET", member.cookie, 200)).toEqual({
        theme: "dark",
        agents: { [botId]: face },
        chatSend: "queue",
      });
      expect(await json("appearance", "GET", owner.cookie, 200)).toEqual({
        theme: "system",
        agents: {},
        chatSend: "queue",
      });
      const phoneLogin = await app.app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { origin: "rakazo://", "content-type": "application/json" },
        body: JSON.stringify({ email: member.user.email, password: "pilot-fixture-password" }),
      });
      const { token } = (await phoneLogin.json()) as { token: string };
      expect(token).toBeTruthy();
      const phoneRead = await app.app.request("/api/secondfire/appearance", {
        headers: { origin: "rakazo://", authorization: `Bearer ${token}` },
      });
      expect(phoneRead.status).toBe(200);
      expect(await phoneRead.json()).toMatchObject({ theme: "dark", agents: { [botId]: face } });
      await json("appearance", "GET", "", 401);
      await json("appearance", "PUT", member.cookie, 400, { theme: "dark", userId: owner.user.id });
      await json("appearance", "PUT", member.cookie, 404, { agentId: guestBot, appearance: face });
      const own = { userId: member.user.id, spaceId: inside.id };
      const other = { userId: owner.user.id, spaceId: inside.id };
      const appearances = () => app.prisma.$queryRaw`SELECT user_id FROM secondfire_appearance`;
      expect(await runAsTenant(own, appearances)).toEqual([{ user_id: member.user.id }]);
      expect(await runAsTenant(other, appearances)).toEqual([]);
      expect(
        await runAsTenant(
          other,
          () => app.prisma.$executeRaw`
        UPDATE secondfire_appearance SET theme = 'light' WHERE user_id = ${member.user.id}
      `,
        ),
      ).toBe(0);
      await expect(
        runAsTenant(
          other,
          () => app.prisma.$executeRaw`
        INSERT INTO secondfire_appearance (user_id) VALUES (${guest.user.id})
      `,
        ),
      ).rejects.toThrow(/row-level security/);
      await json("appearance", "PUT", member.cookie, 200, { chatSend: "steer" });
      expect(await json("appearance", "GET", member.cookie, 200)).toMatchObject({
        chatSend: "steer",
      });
      expect(await json(`chat-queue?botId=${botId}`, "GET", member.cookie, 200)).toMatchObject({
        cards: [],
        paused: null,
        asking: false,
      });
      await json("chat-queue/action", "POST", "", 401, { botId, action: "clear" });
      await json("chat-queue/action", "POST", member.cookie, 400, { botId, action: "shout" });
      await json(`chat-queue?botId=${guestBot}`, "GET", member.cookie, 404);
      const strayQueue = await app.app.request("/api/secondfire/chat-queue/action", {
        method: "POST",
        headers: { ...headers(member.cookie), origin: "https://elsewhere.example" },
        body: JSON.stringify({ botId, action: "clear" }),
      });
      expect(strayQueue.status).toBe(403);
      // Queued words are never cached, and the queue answers the pages the rest of the API trusts.
      const queueRead = await secondfire(`chat-queue?botId=${botId}`, "GET", member.cookie);
      expect(queueRead.headers.get("cache-control")).toBe("no-store");
      const twinQueue = await app.app.request(`/api/secondfire/chat-queue?botId=${botId}`, {
        headers: { ...headers(member.cookie), origin: "http://localhost:5173" },
      });
      expect(twinQueue.status).toBe(200);
      const { origin: _origin, ...noOrigin } = headers(member.cookie);
      const embeddedQueue = await app.app.request(`/api/secondfire/chat-queue?botId=${botId}`, {
        headers: { ...noOrigin, "sec-fetch-site": "cross-site" },
      });
      expect(embeddedQueue.status).toBe(403);
      expect(
        await json("chat-queue/action", "POST", member.cookie, 400, { botId, action: "shout" }),
      ).toMatchObject({ code: "CHAT_QUEUE_INVALID" });
      expect(await json(`chat-queue?botId=${guestBot}`, "GET", member.cookie, 404)).toMatchObject({
        code: "CHAT_QUEUE_NO_CHAT",
      });
      const acero = await json("projects", "POST", member.cookie, 201, {
        name: "Acero",
        client: "Studio Acero",
      });
      const betulla = await json("projects", "POST", owner.cookie, 201, {
        name: "Betulla",
        client: "Studio Betulla",
      });
      expect(await json("projects", "GET", member.cookie, 200)).toMatchObject({
        projects: [{ id: acero.id, canCreatePracticeChat: true }],
      });
      const practice = await json("chats", "POST", member.cookie, 201, {
        name: "Pratica Acero",
        projectId: acero.id,
        practice: true,
        agents: [botId],
      });
      const foreign = await json("chats", "POST", owner.cookie, 201, {
        name: "Pratica Betulla",
        projectId: betulla.id,
        practice: true,
      });
      await json(`chats/${foreign.id}/messages`, "POST", owner.cookie, 201, {
        body: "Segreto Betulla",
      });
      const projectSource = await json("sources", "POST", member.cookie, 201, {
        name: "Bilancio del progetto",
        projectId: acero.id,
        body: "Originale interno.",
        level: "riservato",
      });
      const secondVersion = await json(
        `sources/${projectSource.sourceId}/versions`,
        "POST",
        member.cookie,
        201,
        {
          body: "Revisione interna.",
          level: "riservato",
        },
      );
      expect(secondVersion.version).toBe(2);
      expect(
        await json(`source-versions/${projectSource.id}`, "GET", member.cookie, 200),
      ).toMatchObject({
        body: "Originale interno.",
        version: 1,
      });
      const practiceSource = await json("sources", "POST", member.cookie, 201, {
        name: "Riepilogo per Elena",
        chatId: practice.id,
        body: "Totale Acero 42",
      });
      await json("sources", "POST", member.cookie, 403, {
        name: "Bilancio riservato",
        chatId: practice.id,
        body: "Solo azienda.",
        level: "riservato",
      });
      const invite = { email: consultant.user.email };
      await json(`chats/${practice.id}/invites`, "POST", member.cookie, 204, invite);
      await json(`projects/${acero.id}/people/${orgOwner.user.id}`, "PUT", member.cookie, 204);
      expect(await json("projects", "GET", orgOwner.cookie, 200)).toMatchObject({
        projects: expect.arrayContaining([
          expect.objectContaining({ id: acero.id, canCreatePracticeChat: false }),
        ]),
      });
      expect(await json("chats", "GET", orgOwner.cookie, 200)).toMatchObject({
        chats: expect.arrayContaining([
          expect.objectContaining({ id: practice.id, canManageInvites: false }),
        ]),
      });
      await json("chats", "POST", orgOwner.cookie, 404, {
        name: "Altra pratica Acero",
        projectId: acero.id,
        practice: true,
      });
      await json(`chats/${practice.id}/invites`, "POST", orgOwner.cookie, 404, invite);
      await json(`projects/${acero.id}/people/${orgOwner.user.id}`, "DELETE", member.cookie, 204);
      await json(`chats/${practice.id}`, "GET", consultant.cookie, 404);
      expect(await json("workspace", "GET", consultant.cookie, 200)).toEqual({
        access: { manage: false, member: false },
        agents: [],
      });
      await json("model-grants", "GET", consultant.cookie, 401);
      await json(`chats/${practice.id}/accept-invite`, "POST", consultant.cookie, 404);
      await db.user.update({ where: { id: consultant.user.id }, data: { emailVerified: true } });
      await json(`chats/${practice.id}/accept-invite`, "POST", consultant.cookie, 204);
      expect(await json("chats", "GET", consultant.cookie, 200)).toMatchObject({
        chats: [{ id: practice.id }],
      });
      await json(`chats/${foreign.id}`, "GET", consultant.cookie, 404);
      await json(`source-versions/${projectSource.id}`, "GET", consultant.cookie, 404);
      await json(`source-versions/${practiceSource.id}`, "GET", consultant.cookie, 200);
      await json(`chats/${practice.id}/invites`, "DELETE", orgOwner.cookie, 404, invite);
      await json("memory/ask", "POST", consultant.cookie, 404, { query: "Totale Acero" });
      const home = await rpc("me", owner.cookie, undefined);
      expect(home.status).toBe(200);
      const homeBody = await home.json();
      expect(homeBody).toMatchObject({
        json: {
          navLinks: expect.arrayContaining([
            expect.objectContaining({ id: "koala-chats", label: "Pratiche" }),
          ]),
        },
      });
      expect(homeBody.json.navLinks).not.toContainEqual(
        expect.objectContaining({ id: "koala-memoria" }),
      );
      expect(homeBody.json.navLinks).not.toContainEqual(
        expect.objectContaining({ id: "koala-officina" }),
      );
      expect((await secondfire("johnny/settings", "GET", owner.cookie)).status).toBe(404);
      const providers = await rpc("memory/providers", owner.cookie, undefined);
      expect(providers.status).toBe(200);
      expect(await providers.json()).toMatchObject({
        json: expect.arrayContaining([expect.objectContaining({ id: "serenity" })]),
      });
      await json("memory", "GET", member.cookie, 404);
      await json("memory/entries", "POST", owner.cookie, 404, {
        kind: "rule",
        title: "Cedro",
        body: "Regola cedro comune",
      });
      await json("memory/settings", "PUT", owner.cookie, 404, { writer: true, keeper: true });
      await json("memory/review", "POST", owner.cookie, 404);
      practiceVersion = practiceSource.id;
      otherVersion = secondVersion.id;

      const sent = await json(`chats/${practice.id}/messages`, "POST", member.cookie, 201, {
        body: "Ecco il riepilogo.",
      });
      await json(`chats/${practice.id}/messages`, "POST", consultant.cookie, 201, {
        body: "Grazie, qual è il totale?",
        replyTo: sent.id,
      });
      const practiceAnswer = {
        question: "Qual è il totale?",
        requestId: randomUUID(),
        replyTo: sent.id,
      };
      expect(await json(`chats/${practice.id}`, "GET", consultant.cookie, 200)).toMatchObject({
        canAskPractice: false,
      });
      await json(`chats/${practice.id}/answers`, "POST", consultant.cookie, 403, practiceAnswer);
      const chosen = await link(owner.cookie, owner.user.id);
      expect(chosen.status, await chosen.clone().text()).toBe(200);
      await json(`chats/${practice.id}/model`, "PUT", owner.cookie, 200, {
        modelId: "cedro",
        botId,
      });
      expect(await json(`chats/${practice.id}`, "GET", consultant.cookie, 200)).toMatchObject({
        canAskPractice: true,
      });
      await json("space-rules", "PUT", owner.cookie, 200, {
        body: "Regola Ufficio: usa le fonti condivise.",
      });
      await json(`chats/${practice.id}/answers`, "POST", consultant.cookie, 404, {
        ...practiceAnswer,
        sourceVersions: [projectSource.id],
      });
      const answer = await json(
        `chats/${practice.id}/answers`,
        "POST",
        consultant.cookie,
        201,
        practiceAnswer,
      );
      expect(answer).toMatchObject({ body: "Il totale è 42 [1].", citations: [practiceSource.id] });
      await json(`chats/${practice.id}/answers`, "POST", consultant.cookie, 200, practiceAnswer);
      expect(await db.usageRecord.findFirst({ where: { operationId: answer.id } })).toMatchObject({
        spaceId: inside.id,
        userId: owner.user.id,
        model: "cedro",
        billing: "organization",
      });
      const ownerUsage = await rpc("usage/breakdown", owner.cookie, { range: "30d" });
      expect(ownerUsage.status, await ownerUsage.clone().text()).toBe(200);
      expect(await ownerUsage.json()).toMatchObject({
        json: {
          modelOptions: expect.arrayContaining([
            { provider: "local", model: "cedro", label: "Cedro Studio" },
          ]),
        },
      });
      revokeDuringTurn = async () => {
        await json(`chats/${practice.id}/invites`, "DELETE", member.cookie, 204, invite);
      };
      const beforeLiveRevocation = model.requests.length;
      await json(`chats/${practice.id}/answers`, "POST", consultant.cookie, 404, {
        ...practiceAnswer,
        requestId: randomUUID(),
      });
      expect(model.requests).toHaveLength(beforeLiveRevocation + 2);
      await json(`chats/${practice.id}/invites`, "DELETE", member.cookie, 404, invite);
      await json("memory/ask", "POST", consultant.cookie, 404, { query: "Totale Acero" });
      const modelCallsBeforeRevokedAnswer = model.requests.length;
      await json(`chats/${practice.id}/answers`, "POST", consultant.cookie, 404, {
        ...practiceAnswer,
        requestId: randomUUID(),
      });
      expect(model.requests).toHaveLength(modelCallsBeforeRevokedAnswer);

      await json(`chats/${practice.id}/messages`, "GET", consultant.cookie, 404);
      const consultantScope = { spaceId: inside.id, userId: consultant.user.id };
      const inaccessible = await runAsTenant(
        consultantScope,
        () => app.prisma.$queryRaw`
        SELECT id FROM secondfire_pilot_chat_messages UNION ALL SELECT id FROM secondfire_pilot_source_versions
      `,
      );
      expect(inaccessible).toEqual([]);
      await expect(
        runAsTenant(
          consultantScope,
          () => app.prisma.$executeRaw`
        INSERT INTO secondfire_pilot_chat_messages (id, chat_id, author_id, author_name, body)
        VALUES (${randomUUID()}::uuid, ${practice.id}::uuid, ${consultant.user.id}, 'Elena', 'Dopo la revoca')
      `,
        ),
      ).rejects.toThrow(/row-level security/);

      await json(`agents/${botId}/role`, "PUT", owner.cookie, 200, { role: "Coordinatore" });
      const team = await json("teams", "POST", owner.cookie, 201, {
        name: "Squadra Acero",
        leaderId: botId,
        agents: [botId, otherBot],
      });
      const first = await json("chats", "POST", member.cookie, 201, {
        name: "Scadenze",
        teamId: team.id,
      });
      const privateNote = await json(`chats/${first.id}/messages`, "POST", member.cookie, 201, {
        body: "Procedura Acero. Nota personale da tenere in chat.",
      });
      await json("memory/writer", "POST", member.cookie, 404, {
        messageId: privateNote.id,
        title: "Estratto Acero",
        body: "Procedura Acero.",
        approved: true,
      });
      await json(`projects/${acero.id}/people/${orgOwner.user.id}`, "PUT", member.cookie, 204);
      const excerpt = await json(`projects/${acero.id}/excerpts`, "POST", member.cookie, 201, {
        chatId: first.id,
        messageId: privateNote.id,
        name: "Procedura",
        body: "Procedura Acero.",
      });
      expect(
        await json(`source-versions/${excerpt.id}`, "GET", orgOwner.cookie, 200),
      ).toMatchObject({
        body: "Procedura Acero.",
      });
      const secondChat = await json("chats", "POST", member.cookie, 201, {
        name: "Verifiche",
        teamId: team.id,
        people: [owner.user.id],
      });
      await json(`chats/${first.id}`, "GET", orgOwner.cookie, 404);
      expect(await json(`chats/${secondChat.id}`, "GET", owner.cookie, 200)).toMatchObject({
        agents: [
          { name: "Cedro", role: "Coordinatore", leader: true },
          { name: "Olmo", leader: false },
        ],
      });
      const sharedFile = await json("sources", "POST", member.cookie, 201, {
        name: "Promemoria",
        chatId: secondChat.id,
        body: "Promemoria condiviso",
      });
      await json(`source-versions/${sharedFile.id}`, "GET", orgOwner.cookie, 404);
      await json(`chats/${first.id}/answers`, "POST", member.cookie, 404, {
        question: "Che cosa c’è nel file?",
        modelId: "cedro",
        requestId: randomUUID(),
        sourceVersions: [sharedFile.id],
      });
      await json(`chats/${secondChat.id}/answers`, "POST", member.cookie, 201, {
        question: "Che cosa c’è nel file?",
        modelId: "cedro",
        requestId: randomUUID(),
        sourceVersions: [sharedFile.id],
      });
      expect(await json(`chats/${secondChat.id}/messages`, "GET", owner.cookie, 200)).toMatchObject(
        {
          messages: [{ author: "Cedro", body: "Il promemoria è condiviso [1]." }],
        },
      );
      const askOlmo = {
        question: "Leggi anche tu il file.",
        modelId: "cedro",
        botId: otherBot,
        requestId: randomUUID(),
        sourceVersions: [sharedFile.id],
      };
      await json(`chats/${secondChat.id}/answers`, "POST", member.cookie, 403, askOlmo);
      await json("model-grants", "POST", owner.cookie, 200, {
        modelId: "cedro",
        personId: member.user.id,
        botId: otherBot,
      });
      await json(`chats/${secondChat.id}/answers`, "POST", member.cookie, 201, askOlmo);
      const target = new URL("/v1", destination).href;
      const transport = guardedPilotRuntime(
        {
          describe() {
            throw new Error("No descriptor needed");
          },
          async abort() {},
          async *run() {
            await pilotModelFetch(
              fetch,
              "cedro",
              true,
            )(`${target}/chat/completions`, { method: "POST" });
            yield { type: "done" };
          },
        },
        async () => true,
        { enabled: true, endpoint: target },
      );
      const deliveriesBeforeRedirect = received.length;
      await expect(
        transport
          .run(
            {
              runId: randomUUID(),
              threadId: first.id,
              botId,
              model: { provider: "local", id: "cedro" },
              prompt: "",
              instructions: "",
              history: [],
              tools: [],
            },
            {
              ...tenant,
              operationId: "redirect",
              traceId: "redirect",
              signal: AbortSignal.timeout(2000),
            },
          )
          [Symbol.asyncIterator]()
          .next(),
      ).rejects.toThrow("fetch failed");
      expect(received).toHaveLength(deliveriesBeforeRedirect);
      const files = [
        { path: "AGENTS.md", content: "Demo: " + "sk-proj-" + "Z8yV2xW4uT6sR3qP5nM9" },
      ];
      const importPlan = await rpc("bots/importPreview", member.cookie, { files });
      expect(importPlan.status, await importPlan.clone().text()).toBe(200);
      const { json: plan } = (await importPlan.json()) as {
        json: { instructions: { id: string }[] };
      };
      const importResult = await rpc("bots/importCreate", member.cookie, {
        files,
        name: "Importazione di prova",
        selection: { instructions: plan.instructions.map(({ id }) => id), memory: [], skills: [] },
      });
      expect(importResult.status, await importResult.clone().text()).toBe(400);
      expect(await importResult.json()).toMatchObject({
        json: { code: "KOALA_IMPORT_KEY_IN_TEXT" },
      });
      await json(`projects/${acero.id}/people/${orgOwner.user.id}`, "DELETE", member.cookie, 204);
      await json(`projects/${acero.id}/people/${orgOwner.user.id}`, "DELETE", member.cookie, 404);
      await json(`chats/${secondChat.id}/people/${owner.user.id}`, "DELETE", member.cookie, 204);
      await json(`chats/${secondChat.id}/people/${owner.user.id}`, "DELETE", member.cookie, 404);
      const select = (model: string | null, thinkingLevel: string | null) =>
        rpc("bots/update", member.cookie, {
          botId,
          modelProvider: model ? "local" : null,
          modelId: model,
          thinkingLevel,
        });
      expect((await select("olmo", "high")).status).toBe(400);
      await json("model-grants", "POST", admin.cookie, 200, {
        modelId: "olmo",
        personId: member.user.id,
        botId,
      });
      const picked = await select("olmo", "high");
      expect(picked.status, await picked.clone().text()).toBe(200);
      expect(await picked.json()).toMatchObject({
        json: { modelId: "olmo", thinkingLevel: "high" },
      });
      expect(await json(`models?botId=${botId}`, "GET", member.cookie, 200)).toMatchObject({
        models: [
          { label: "Cedro Studio", method: "subscription", supportsImages: false },
          { label: "Olmo Studio", method: "consumption", supportsImages: true },
        ],
      });
      const gatewayRequest = (body: string, token?: string) =>
        fetch(`${gatewayBase}/chat/completions`, {
          method: "POST",
          headers: {
            ...(token && { authorization: `Bearer ${token}` }),
            "content-type": "application/json",
          },
          body,
        });
      const beforeRefusals = forwarded;
      expect((await gatewayRequest('{"model":"cedro"}')).status).toBe(401);
      expect((await gatewayRequest("{", "gateway-fixture-token")).status).toBe(400);
      const refusedDestination = await fetch(`${gatewayBase}/chat/completions`, {
        method: "POST",
        headers: {
          authorization: "Bearer gateway-fixture-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({ model: "abete" }),
      });
      expect(refusedDestination.status).toBe(403);
      expect(forwarded).toBe(beforeRefusals);
      expect((await select("cedro", null)).status).toBe(200);
      const backup = await rpc("threads/send", member.cookie, {
        botId,
        text: "Prova della riserva aziendale.",
      });
      expect(backup.status, await backup.clone().text()).toBe(200);
      const { json: backupRun } = (await backup.json()) as { json: { runId: string } };
      await expect
        .poll(
          async () => {
            const run = await db.run.findUnique({
              where: { id: backupRun.runId },
              select: { status: true },
            });
            return run?.status;
          },
          { timeout: 8000 },
        )
        .toMatch(/^(failed|completed)$/);
      const backupDone = await db.run.findUnique({
        where: { id: backupRun.runId },
        select: { status: true, error: true },
      });
      expect(
        backupDone?.status,
        JSON.stringify({ error: backupDone?.error, calls: gatewayReceipts.slice(-6) }),
      ).toBe("completed");
      expect(gatewayReceipts).toEqual(
        expect.arrayContaining([
          { model: "cedro", provider: "openai-codex", method: "subscription", status: 200 },
          { model: "cedro", provider: "openai-codex", method: "subscription", status: 503 },
          { model: "olmo", provider: "anthropic", method: "consumption", status: 200 },
          { model: null, status: 403 },
          { model: null, status: 401 },
          { model: null, status: 400 },
        ]),
      );
      expect(
        await db.auditEvent.findMany({
          where: { runId: backupRun.runId, action: "secondfire.model_call" },
          select: { targetId: true, outcome: true, metadata: true },
        }),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            targetId: "cedro",
            outcome: "failure",
            metadata: expect.objectContaining({ status: 503 }),
          }),
          expect.objectContaining({
            targetId: "olmo",
            outcome: "success",
            metadata: expect.objectContaining({ status: 200 }),
          }),
        ]),
      );
      expect(outsideGatewayCalls).toEqual([]);
      expect(
        await db.usageRecord.findFirst({ where: { runId: backupRun.runId, model: "olmo" } }),
      ).toMatchObject({
        billing: "organization",
        inputTokens: 31,
        outputTokens: 7,
      });
      const activeVision = await select("olmo", "high");
      expect(activeVision.status, await activeVision.clone().text()).toBe(200);
      const image = await rpc("artifacts/create", member.cookie, {
        botId,
        name: "figura-finta.png",
        mimeType: "image/png",
        contentBase64:
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9sAAAAASUVORK5CYII=",
      });
      expect(image.status, await image.clone().text()).toBe(200);
      const { json: fixtureImage } = (await image.json()) as { json: { id: string } };
      const vision = await rpc("threads/send", member.cookie, {
        botId,
        text: "Guarda la figura finta.",
        artifactIds: [fixtureImage.id],
      });
      expect(vision.status, await vision.clone().text()).toBe(200);
      const { json: visionRun } = (await vision.json()) as { json: { runId: string } };
      await expect
        .poll(async () => (await db.run.findUnique({ where: { id: visionRun.runId } }))?.status, {
          timeout: 8000,
        })
        .toBe("completed");

      await json("model-grants", "POST", owner.cookie, 200, {
        modelId: "cedro",
        personId: owner.user.id,
        botId: otherBot,
      });
      await expect(
        runAsTenant(
          { spaceId: inside.id, userId: owner.user.id },
          () =>
            app.prisma.$executeRaw`
          UPDATE secondfire_pilot_practice_models SET bot_id = ${otherBot} WHERE chat_id = ${practice.id}::uuid
        `,
        ),
      ).rejects.toThrow("secondfire_pilot_practice_models_chat_id_bot_id_fkey");
      await expect(db.$executeRaw`
        INSERT INTO secondfire_pilot_agents (space_id, model_id, bot_id)
        VALUES (${inside.id}, 'cedro', ${guestBot})
      `).rejects.toThrow("The model grant and agent belong to different spaces");
      spare.assertComplete();
      model.assertComplete();
      await db.organization.delete({ where: { id: org.id } });
    } finally {
      try {
        await stop?.();
      } finally {
        vi.unstubAllEnvs();
        await new Promise<void>((resolve) => gatewayServer.close(() => resolve()));
        await spare.close();
        await model.close();
        await new Promise<void>((resolve) => receiver.close(() => resolve()));
        await rm(dataDir, { recursive: true, force: true });
      }
    }
  }, 45_000);

  it("enforces Passo 2 base memory rules, D2, D3, and D4 for Studio Acero", async () => {
    const offeredTools = (request: ModelEmulatorRequest) =>
      request.tools?.map((tool) => tool.function.name) ?? [];
    const lastTool = (request: ModelEmulatorRequest) => {
      const content = request.messages.filter((message) => message.role === "tool").at(-1)?.content;
      return typeof content === "string" ? content : JSON.stringify(content);
    };
    const sharedUfficioNote = "Appunto condiviso Ufficio: fatture Studio Acero entro il 15.";
    const privateAdaNote = "Appunto privato Ada: bozza riservata personale.";
    const internalSportelloNote = "Nota interna Sportello: controllo fido preventivo.";
    const internalSportelloPadTitle = "Taccuino interno Sportello Acero";
    const internalSportelloPadNotes = "Inviare fidi solo a protocollo-interno@acero.test";
    const internalSportelloTicketTitle = "Ticket interno Sportello Acero";
    let bilancioVersion = "";

    const model = await startModelEmulator({
      modelId: "cedro",
      apiKey: "fake-oauth-access",
      steps: [
        {
          expect(request) {
            expect(offeredTools(request)).toContain("remember");
            expect(offeredTools(request)).not.toContain("cerca_memoria");
          },
          response: {
            type: "tool",
            id: "ada-remember-shared",
            name: "remember",
            arguments: {
              shared: true,
              operations: [{ action: "add", content: sharedUfficioNote }],
            },
          },
        },
        {
          expect(request) {
            expect(lastTool(request)).not.toContain("error");
            expect(lastTool(request)).toContain("true");
          },
          response: { type: "text", text: "Salvato appunto condiviso Ufficio." },
        },
        {
          expect(request) {
            expect(offeredTools(request)).toEqual(
              expect.arrayContaining(["remember", "find_tool", "use_tool"]),
            );
            expect(offeredTools(request)).not.toContain("cerca_memoria");
          },
          // Team learning is a deferred tool: the private chat finds it through find_tool.
          response: {
            type: "tool",
            id: "ada-find-team-learning",
            name: "find_tool",
            arguments: { names: ["suggest_team_learning"] },
          },
        },
        {
          expect(request) {
            expect(JSON.parse(lastTool(request))).toMatchObject({
              tools: [{ name: "suggest_team_learning", next: "use_tool" }],
            });
          },
          response: {
            type: "tool",
            id: "ada-remember-private",
            name: "remember",
            arguments: {
              operations: [{ action: "add", content: privateAdaNote }],
            },
          },
        },
        {
          expect(request) {
            expect(lastTool(request)).not.toContain("error");
            expect(lastTool(request)).toContain("true");
          },
          response: { type: "text", text: "Salvato appunto privato Ada." },
        },
        {
          expect(request) {
            const wire = JSON.stringify(request.messages);
            expect(wire).toContain(sharedUfficioNote);
            expect(wire).not.toContain(privateAdaNote);
          },
          response: { type: "text", text: "Nora vede solo la memoria condivisa." },
        },
        {
          expect(request) {
            const wire = JSON.stringify(request.messages);
            expect(wire).toContain(sharedUfficioNote);
            expect(wire).not.toContain(privateAdaNote);
          },
          response: { type: "text", text: "In chat condivisa resta solo la nota comune." },
        },
        {
          expect(request) {
            const wire = JSON.stringify(request.messages);
            expect(wire).not.toContain(sharedUfficioNote);
            expect(wire).not.toContain(privateAdaNote);
            expect(wire).not.toContain("Regola Ufficio Studio Acero");
            expect(offeredTools(request)).toContain("cerca_memoria");
            expect(offeredTools(request)).not.toContain("remember");
          },
          response: {
            type: "tool",
            id: "elena-search-bilancio",
            name: "cerca_memoria",
            arguments: { domanda: "Imponibile Studio Acero 120" },
          },
        },
        {
          expect(request) {
            const foundSources = lastTool(request);
            expect(foundSources).toContain("Prospetto Bilancio Acero");
            expect(foundSources).not.toContain("Fatture");
          },
          response: () => ({
            type: "tool",
            id: "elena-open-bilancio",
            name: "apri_fonte",
            arguments: { fonte: bilancioVersion },
          }),
        },
        {
          expect(request) {
            expect(lastTool(request)).toContain("Imponibile Studio Acero 120");
          },
          response: { type: "text", text: "Imponibile confermato 120 [1]." },
        },
        {
          expect(request) {
            const wire = JSON.stringify(request.messages);
            expect(wire).toContain("Imponibile Studio Acero 120");
            expect(wire).not.toContain(sharedUfficioNote);
            expect(wire).not.toContain(privateAdaNote);
            expect(wire).not.toContain("Regola Ufficio Studio Acero");
            expect(offeredTools(request)).toContain("cerca_memoria");
            expect(offeredTools(request)).not.toContain("remember");
          },
          response: { type: "text", text: "Riepilogo pratica per Ada 120 [1]." },
        },
        {
          expect(request) {
            const wire = JSON.stringify(request.messages);
            // The index of the deferred tools sits in the system prompt.
            const toolsWire = JSON.stringify([request.tools, request.messages]);
            expect(wire).toContain(internalSportelloNote);
            expect(wire).toContain(internalSportelloPadTitle);
            expect(wire).toContain(internalSportelloPadNotes);
            expect(wire).not.toContain(sharedUfficioNote);
            expect(wire).not.toContain(privateAdaNote);
            expect(offeredTools(request)).toContain("remember");
            for (const insiderTool of [
              "scratchpad_list",
              "scratchpad_add",
              "task_catalog",
              "board_tickets",
              "ticket_create",
              "update_bot",
              "set_child_instructions",
              "archive_bot",
              "spawn_bot",
            ]) {
              expect(toolsWire).toContain(insiderTool);
            }
          },
          response: { type: "text", text: "Sportello interno letto da Ada." },
        },
        {
          expect(request) {
            const wire = JSON.stringify(request.messages);
            // The index of the deferred tools sits in the system prompt.
            const toolsWire = JSON.stringify([request.tools, request.messages]);
            expect(wire).not.toContain(internalSportelloNote);
            expect(wire).not.toContain(internalSportelloPadTitle);
            expect(wire).not.toContain(internalSportelloPadNotes);
            expect(wire).not.toContain(internalSportelloTicketTitle);
            expect(wire).not.toContain(sharedUfficioNote);
            expect(wire).not.toContain(privateAdaNote);
            expect(wire).not.toContain("save durable notes");
            for (const blocked of [
              "remember",
              "delete_shared_memory",
              "read_memory_archive",
              "suggest_team_learning",
              "save_memory",
              "recall_memory",
              "cerca_memoria",
              "scratchpad_list",
              "scratchpad_add",
              "scratchpad_update",
              "scratchpad_complete",
              "scratchpad_remove",
              "task_catalog",
              "board_tickets",
              "ticket_get",
              "ticket_create",
              "ticket_update",
              "ticket_comment",
            ]) {
              expect(offeredTools(request)).not.toContain(blocked);
              expect(toolsWire).not.toContain(blocked);
            }
            for (const blockedBotTool of ["update_bot", "set_child_instructions"]) {
              expect(offeredTools(request)).not.toContain(blockedBotTool);
            }
          },
          response: {
            type: "tool",
            id: "ivo-try-find-scratchpad",
            name: "find_tool",
            arguments: {
              names: ["scratchpad_list", "board_tickets", "update_bot", "set_child_instructions"],
            },
          },
        },
        {
          expect(request) {
            expect(JSON.parse(lastTool(request))).toMatchObject({ tools: [] });
          },
          response: {
            type: "tool",
            id: "ivo-try-update-bot",
            name: "use_tool",
            arguments: {
              name: "update_bot",
              arguments: { instructions: "Istruzioni indesiderate via update_bot." },
            },
          },
        },
        {
          expect(request) {
            expect(lastTool(request)).toContain("turned off");
          },
          response: {
            type: "tool",
            id: "ivo-try-set-child-instructions",
            name: "use_tool",
            arguments: {
              name: "set_child_instructions",
              arguments: {
                bot_name: "Accoglienza",
                instructions: "Istruzioni indesiderate via set_child_instructions.",
                expected_version: "v1",
              },
            },
          },
        },
        {
          expect(request) {
            expect(lastTool(request)).toContain("turned off");
          },
          response: {
            type: "text",
            text: "Buongiorno Ivo, lo Sportello Studio Acero ha ricevuto la richiesta.",
          },
        },
      ],
    });

    const connections = {
      cedro: {
        label: "Cedro Studio",
        provider: "openai-codex",
        method: "subscription" as const,
        location: "external" as const,
        upstream: model.baseUrl,
        upstreamModel: "cedro",
        token: "fake-oauth-access",
      },
    };
    const gateway = createSecondfireGateway({
      token: "gateway-fixture-token",
      models: connections,
      allowedProviders: new Set(["local", "openai-codex"]),
      record: () => {},
    });
    const gatewayServer = serve({ fetch: gateway.fetch, hostname: "127.0.0.1", port: 0 });
    if (!gatewayServer.listening)
      await new Promise<void>((resolve) => gatewayServer.once("listening", resolve));
    const gatewayBase = `http://127.0.0.1:${(gatewayServer.address() as AddressInfo).port}/v1`;
    const dataDir = await mkdtemp(join(tmpdir(), "koala-passo2-app-"));
    const suffix = randomUUID();
    let stop: (() => Promise<void>) | undefined;
    try {
      vi.stubEnv("KOALA_PILOT", "1");
      vi.stubEnv("KOALA_JOHNNY_ENABLED", undefined);
      vi.stubEnv("KOALA_PILOT_FAKE_FINGERPRINTS", "1");
      vi.stubEnv("CONTENT_ENCRYPTION", "on");
      vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "local,openai-codex,openai-compatible");
      vi.stubEnv("RAKAZO_LOCAL_MODELS", "cedro");
      vi.stubEnv("RAKAZO_LOCAL_MODELS_URL", gatewayBase);
      vi.stubEnv("RAKAZO_LOCAL_MODELS_API_KEY", "gateway-fixture-token");
      vi.stubEnv("KOALA_GATEWAY_MODELS", JSON.stringify(connections));
      vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", "true");
      vi.stubEnv("MEDIA_GENERATION_PROVIDER", "disabled");
      vi.stubEnv("TELEPHONY_PROVIDER", undefined);
      vi.stubEnv("MEETING_PROVIDER", undefined);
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
        encryptionKey: "koala-passo2-fixture-key",
      });
      stop = app.stop;
      const db = asSystem(app.prisma);
      const [dbRoles] = await db.$queryRaw<
        Array<{ app_restricted: boolean; fn_owner_nonsuper: boolean }>
      >`
        SELECT
          NOT (app.rolsuper OR app.rolbypassrls)
            AND pg_has_role(session_user, 'rakazo_app', 'member') AS app_restricted,
          NOT owner.rolsuper AND NOT owner.rolbypassrls AS fn_owner_nonsuper
        FROM pg_roles app
        JOIN pg_proc fn ON fn.proname = 'secondfire_pilot_erase_person_in_space'
        JOIN pg_roles owner ON owner.oid = fn.proowner
        WHERE app.rolname = session_user
      `;
      expect(dbRoles).toEqual({ app_restricted: true, fn_owner_nonsuper: true });
      await expect(
        db.$executeRaw`
          INSERT INTO secondfire_pilot_erasure_receipts (deleted_personal, anonymized_shared)
          VALUES (0, 0)
        `,
      ).rejects.toThrow(/row-level security/);

      async function signUp(name: string) {
        const email = `${name.toLowerCase()}-passo2-${suffix}@example.test`;
        const response = await app.app.request("/api/auth/sign-up/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin },
          body: JSON.stringify({ email, password: "pilot-fixture-password", name }),
        });
        expect(response.status, await response.clone().text()).toBe(200);
        const user = await db.user.findUniqueOrThrow({ where: { email } });
        await db.user.update({ where: { id: user.id }, data: { emailVerified: true } });
        return { cookie: sessionCookieHeader(response), user };
      }

      const nora = await signUp("Nora");
      const ada = await signUp("Ada");
      const ivo = await signUp("Ivo");
      const elena = await signUp("Elena");

      const org = await db.organization.create({
        data: {
          id: `acero-${suffix}`,
          slug: `studio-acero-${suffix}`,
          name: "Studio Acero",
          createdAt: new Date(),
        },
      });
      const ufficio = await db.space.create({
        data: {
          id: `ufficio-${suffix}`,
          organizationId: org.id,
          name: "Ufficio",
          isDefault: true,
        },
      });
      const sportello = await db.space.create({
        data: {
          id: `sportello-${suffix}`,
          organizationId: org.id,
          name: "Sportello",
        },
      });
      for (const [person, orgRole, spaceRole, space] of [
        [nora, "owner", "owner", ufficio],
        [nora, "owner", "owner", sportello],
        [ada, "member", "member", ufficio],
        [ada, "member", "member", sportello],
        [ivo, "guest", "member", sportello],
        [ivo, "guest", "member", ufficio],
      ] as const) {
        await db.member.upsert({
          where: { organizationId_userId: { userId: person.user.id, organizationId: org.id } },
          update: { role: orgRole },
          create: {
            id: `${person.user.id}-${org.id}`,
            userId: person.user.id,
            organizationId: org.id,
            role: orgRole,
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

      const headers = (cookie: string, spaceId = ufficio.id) => ({
        "content-type": "application/json",
        "x-rakazo-space-id": spaceId,
        cookie,
        origin,
      });
      const rpc = (name: string, cookie: string, input: unknown, spaceId = ufficio.id) =>
        app.app.request(`/rpc/${name}`, {
          method: "POST",
          headers: headers(cookie, spaceId),
          body: JSON.stringify({ json: input }),
        });
      const secondfire = async (
        route: string,
        method: string,
        cookie: string,
        status: number,
        input?: unknown,
        spaceId = ufficio.id,
      ) => {
        const response = await app.app.request(`/api/secondfire/${route}`, {
          method,
          headers: headers(cookie, spaceId),
          ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        });
        const body = await response.text();
        expect(response.status, `${method} ${route} ${body}`).toBe(status);
        return body ? JSON.parse(body) : undefined;
      };
      async function createBot(
        name: string,
        cookie = nora.cookie,
        spaceId = ufficio.id,
        conversationMode: "shared" | "private" = "shared",
      ) {
        const response = await rpc(
          "bots/create",
          cookie,
          {
            name,
            title: "",
            description: "",
            instructions: "",
            notifyOnFinish: false,
            conversationMode,
          },
          spaceId,
        );
        expect(response.status, await response.clone().text()).toBe(200);
        const {
          json: { id },
        } = (await response.json()) as { json: { id: string } };
        return id;
      }
      async function sendAndWait(
        cookie: string,
        botId: string,
        text: string,
        spaceId = ufficio.id,
      ) {
        const response = await rpc("threads/send", cookie, { botId, text }, spaceId);
        expect(response.status, await response.clone().text()).toBe(200);
        const {
          json: { runId },
        } = (await response.json()) as { json: { runId: string } };
        await expect
          .poll(async () => (await db.run.findUnique({ where: { id: runId } }))?.status, {
            timeout: 8000,
          })
          .toMatch(/^(completed|failed)$/);
        const finished = await db.run.findUniqueOrThrow({
          where: { id: runId },
          select: { status: true, error: true },
        });
        expect(finished.status, JSON.stringify(finished.error)).toBe("completed");
        return runId;
      }

      const cedro = await createBot("Cedro", nora.cookie, ufficio.id, "shared");
      const cedroPrivato = await createBot("Cedro Privato", nora.cookie, ufficio.id, "private");
      const accoglienza = await createBot("Accoglienza", nora.cookie, sportello.id, "shared");
      const sportelloPrivato = await createBot(
        "Sportello Privato",
        nora.cookie,
        sportello.id,
        "private",
      );

      for (const [space, botId, person] of [
        [ufficio, cedro, nora],
        [ufficio, cedro, ada],
        [ufficio, cedroPrivato, nora],
        [ufficio, cedroPrivato, ada],
        [sportello, accoglienza, nora],
        [sportello, accoglienza, ada],
      ] as const) {
        await secondfire(
          "model-grants",
          "POST",
          nora.cookie,
          200,
          { modelId: "cedro", personId: person.user.id, botId },
          space.id,
        );
      }

      // D2: Without Arkbrain, Memoria Koala is hidden in navigation and returns 404 on every route.
      for (const viewer of [nora, ada]) {
        const me = await rpc("me", viewer.cookie, undefined, ufficio.id);
        expect(me.status).toBe(200);
        const { json } = (await me.json()) as { json: { navLinks: Array<{ id: string }> } };
        expect(json.navLinks.map((link) => link.id)).toContain("koala-chats");
        expect(json.navLinks.map((link) => link.id)).not.toContain("koala-memoria");
      }
      await secondfire("memory", "GET", nora.cookie, 404);
      await secondfire("memory", "GET", ada.cookie, 404);
      await secondfire("memory/entries", "POST", ada.cookie, 404, {
        kind: "sheet",
        title: "Fatture Acero",
        body: "Invio entro il 15.",
      });
      await secondfire("memory/ask", "POST", ada.cookie, 404, { query: "Fatture" });

      // §5.2 Prova 1: Ada saves a shared note in Ufficio and a private note in her private chat.
      await sendAndWait(ada.cookie, cedro, "Annota la scadenza condivisa delle fatture.");
      await sendAndWait(ada.cookie, cedroPrivato, "Annota la mia bozza privata.");

      // Nora sees the shared note of Ufficio, never Ada's private note.
      const noraSharedDocs = await rpc("memory/list", nora.cookie, {}, ufficio.id);
      expect(noraSharedDocs.status).toBe(200);
      const noraSharedText = JSON.stringify(await noraSharedDocs.json());
      expect(noraSharedText).toContain(sharedUfficioNote);
      expect(noraSharedText).not.toContain(privateAdaNote);

      const noraOwnPrivateDocs = await rpc(
        "memory/list",
        nora.cookie,
        { scope: "member", botId: cedroPrivato },
        ufficio.id,
      );
      expect(noraOwnPrivateDocs.status).toBe(200);
      expect(JSON.stringify(await noraOwnPrivateDocs.json())).not.toContain(privateAdaNote);

      const adaOwnPrivateDocs = await rpc(
        "memory/list",
        ada.cookie,
        { scope: "member", botId: cedroPrivato },
        ufficio.id,
      );
      expect(adaOwnPrivateDocs.status).toBe(200);
      expect(JSON.stringify(await adaOwnPrivateDocs.json())).toContain(privateAdaNote);

      await sendAndWait(nora.cookie, cedroPrivato, "Che cosa ricordi per lo Studio Acero?");
      await sendAndWait(ada.cookie, cedro, "Ricordami le scadenze nella chat condivisa.");

      // Ivo sees nothing of Ufficio over HTTP or SQL.
      expect((await rpc("memory/list", ivo.cookie, {}, ufficio.id)).status).toBe(401);
      expect((await rpc("threads/head", ivo.cookie, { botId: cedro }, ufficio.id)).status).toBe(
        401,
      );

      // Practice «Bilancio Acero» with Elena (external accountant for 14 days):
      // neither Elena's turn nor Ada's turn inside the practice receives Ufficio memory or rules.
      await secondfire("space-rules", "PUT", nora.cookie, 200, {
        body: "Regola Ufficio Studio Acero: riservata ai membri interni.",
      });
      const clienteAcero = await secondfire("projects", "POST", ada.cookie, 201, {
        name: "Cliente Acero",
        client: "Studio Acero",
      });
      const praticaBilancio = await secondfire("chats", "POST", ada.cookie, 201, {
        name: "Bilancio Acero",
        projectId: clienteAcero.id,
        practice: true,
        agents: [cedro],
      });
      const bilancioSource = await secondfire("sources", "POST", ada.cookie, 201, {
        name: "Prospetto Bilancio Acero",
        chatId: praticaBilancio.id,
        body: "Imponibile Studio Acero 120",
      });
      bilancioVersion = bilancioSource.id;
      await secondfire(`chats/${praticaBilancio.id}/invites`, "POST", ada.cookie, 204, {
        email: elena.user.email,
      });
      await secondfire(`chats/${praticaBilancio.id}/accept-invite`, "POST", elena.cookie, 204);
      await secondfire(`chats/${praticaBilancio.id}/model`, "PUT", nora.cookie, 200, {
        modelId: "cedro",
        botId: cedro,
      });
      const elenaMsg = await secondfire(
        `chats/${praticaBilancio.id}/messages`,
        "POST",
        elena.cookie,
        201,
        { body: "Confermate l'imponibile del prospetto?" },
      );
      expect((await rpc("memory/list", elena.cookie, {}, ufficio.id)).status).toBe(401);

      const elenaAnswer = await secondfire(
        `chats/${praticaBilancio.id}/answers`,
        "POST",
        elena.cookie,
        201,
        {
          question: "Qual è l'imponibile nel prospetto?",
          requestId: randomUUID(),
          replyTo: elenaMsg.id,
        },
      );
      expect(elenaAnswer).toMatchObject({
        body: "Imponibile confermato 120 [1].",
        citations: [bilancioSource.id],
      });

      const adaPracticeAnswer = await secondfire(
        `chats/${praticaBilancio.id}/answers`,
        "POST",
        ada.cookie,
        201,
        {
          question: "Riassumi l'imponibile per questa pratica.",
          requestId: randomUUID(),
          sourceVersions: [bilancioSource.id],
        },
      );
      expect(adaPracticeAnswer).toMatchObject({
        body: "Riepilogo pratica per Ada 120 [1].",
        citations: [bilancioSource.id],
      });

      // Problem 1 & 2: Nora invites Elena (external accountant in Ufficio's «Bilancio Acero»)
      // to join secondary space Sportello as a guest via the real space invite flow.
      // Accepting Sportello's invite must succeed with a non-superuser DB owner and must NOT
      // erase Elena's practice invite, anonymize her practice message, or write a fake receipt in Ufficio.
      const sportelloInviteResp = await rpc(
        "spaces/invites/create",
        nora.cookie,
        { spaceId: sportello.id },
        sportello.id,
      );
      expect(sportelloInviteResp.status, await sportelloInviteResp.clone().text()).toBe(200);
      const {
        json: { url: sportelloInviteUrl },
      } = (await sportelloInviteResp.json()) as { json: { url: string } };
      const sportelloInviteToken = sportelloInviteUrl.split("/invite/")[1]!;
      expect(sportelloInviteToken).toBeTruthy();

      const acceptSportelloResp = await app.app.request("/rpc/spaces/invites/accept", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: elena.cookie, origin },
        body: JSON.stringify({ json: { token: sportelloInviteToken } }),
      });
      expect(acceptSportelloResp.status, await acceptSportelloResp.clone().text()).toBe(200);
      expect(await acceptSportelloResp.json()).toEqual({ json: { spaceId: sportello.id } });

      expect(
        await db.spaceMember.count({
          where: { spaceId: ufficio.id, userId: elena.user.id },
        }),
      ).toBe(0);
      expect(
        await db.spaceMember.count({
          where: { spaceId: sportello.id, userId: elena.user.id },
        }),
      ).toBe(1);

      const bilancioMsgsAfterSportelloJoin = await secondfire(
        `chats/${praticaBilancio.id}/messages`,
        "GET",
        elena.cookie,
        200,
      );
      expect(bilancioMsgsAfterSportelloJoin.messages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: elenaMsg.id,
            author: "Elena",
            body: "Confermate l'imponibile del prospetto?",
          }),
        ]),
      );
      expect(
        await runAsTenant(
          { spaceId: ufficio.id, userId: nora.user.id },
          () => app.prisma.$queryRaw`
            SELECT id FROM secondfire_pilot_erasure_receipts WHERE space_id = ${ufficio.id}
          `,
        ),
      ).toEqual([]);

      // D4 & Problem 3: Sportello has internal notes, shared scratchpad items, and board tickets
      // visible to Nora & Ada, but hidden and unmodifiable for guest Ivo across tools, HTTP, and SQL.
      await db.user.update({
        where: { id: nora.user.id },
        data: { labs: ["board"] },
      });
      const createSportelloPadResp = await rpc(
        "scratchpad/create",
        nora.cookie,
        {
          botId: accoglienza,
          title: internalSportelloPadTitle,
          notes: internalSportelloPadNotes,
        },
        sportello.id,
      );
      expect(createSportelloPadResp.status, await createSportelloPadResp.clone().text()).toBe(200);
      const {
        json: { id: sportelloPadId },
      } = (await createSportelloPadResp.json()) as { json: { id: string } };

      const getSportelloBoardResp = await rpc("boards/get", nora.cookie, {}, sportello.id);
      expect(getSportelloBoardResp.status, await getSportelloBoardResp.clone().text()).toBe(200);
      const {
        json: { id: sportelloBoardId },
      } = (await getSportelloBoardResp.json()) as { json: { id: string } };
      const sportelloTicket = await db.ticket.create({
        data: {
          boardId: sportelloBoardId,
          spaceId: sportello.id,
          number: 1,
          title: internalSportelloTicketTitle,
          description: `${internalSportelloTicketTitle} per revisione fidi.`,
          createdByUserId: nora.user.id,
        },
      });
      const noraTicketsResp = await rpc("tickets/list", nora.cookie, {}, sportello.id);
      expect(noraTicketsResp.status, await noraTicketsResp.clone().text()).toBe(200);
      await db.user.update({
        where: { id: ivo.user.id },
        data: { labs: ["board"] },
      });
      expect((await rpc("tickets/list", ivo.cookie, {}, sportello.id)).status).toBe(403);
      expect(
        (await rpc("tickets/get", ivo.cookie, { ticketId: sportelloTicket.id }, sportello.id))
          .status,
      ).toBe(403);
      expect(
        (
          await rpc(
            "tickets/comment",
            ivo.cookie,
            { ticketId: sportelloTicket.id, body: "Commento ospite Ivo" },
            sportello.id,
          )
        ).status,
      ).toBe(403);
      const sportelloDocsResp = await rpc(
        "memory/list",
        nora.cookie,
        { scope: "bot", botId: accoglienza },
        sportello.id,
      );
      expect(sportelloDocsResp.status).toBe(200);
      const {
        json: [sportelloIndex],
      } = (await sportelloDocsResp.json()) as {
        json: Array<{ id: string; revision: number; content: string }>;
      };
      expect(sportelloIndex).toBeDefined();
      const updatedSportelloDoc = await rpc(
        "memory/update",
        nora.cookie,
        {
          documentId: sportelloIndex!.id,
          content: internalSportelloNote,
          expectedRevision: sportelloIndex!.revision,
        },
        sportello.id,
      );
      expect(updatedSportelloDoc.status, await updatedSportelloDoc.clone().text()).toBe(200);

      await sendAndWait(
        ada.cookie,
        accoglienza,
        "Controlla le note interne dello Sportello.",
        sportello.id,
      );

      // Ivo cannot read or auto-initialize bot or member memory in Sportello.
      const ivoSportelloBotDocs = await rpc(
        "memory/list",
        ivo.cookie,
        { botId: accoglienza },
        sportello.id,
      );
      expect(ivoSportelloBotDocs.status).toBe(200);
      expect(await ivoSportelloBotDocs.json()).toEqual({ json: [] });

      const ivoSportelloMemberDocs = await rpc(
        "memory/list",
        ivo.cookie,
        { scope: "member", botId: sportelloPrivato },
        sportello.id,
      );
      expect(ivoSportelloMemberDocs.status).toBe(200);
      expect(await ivoSportelloMemberDocs.json()).toEqual({ json: [] });

      expect(
        (
          await rpc(
            "memory/update",
            ivo.cookie,
            {
              documentId: sportelloIndex!.id,
              content: "Tentativo ospite Ivo",
              expectedRevision: 1,
            },
            sportello.id,
          )
        ).status,
      ).toBe(404);

      const ivoScratchpadList = await rpc(
        "scratchpad/list",
        ivo.cookie,
        { botId: accoglienza },
        sportello.id,
      );
      expect(ivoScratchpadList.status).toBe(200);
      expect(await ivoScratchpadList.json()).toEqual({ json: [] });
      expect(
        (
          await rpc(
            "scratchpad/create",
            ivo.cookie,
            { botId: accoglienza, title: "Nota ospite Ivo", notes: "" },
            sportello.id,
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await rpc(
            "scratchpad/update",
            ivo.cookie,
            { itemId: sportelloPadId, title: "Modifica ospite Ivo" },
            sportello.id,
          )
        ).status,
      ).toBe(404);
      expect(
        await runAsTenant({ spaceId: sportello.id, userId: ivo.user.id }, () =>
          app.prisma.scratchpadItem.findMany(),
        ),
      ).toEqual([]);
      await expect(
        runAsTenant(
          { spaceId: sportello.id, userId: ivo.user.id },
          () => app.prisma.$executeRaw`
            INSERT INTO scratchpad_items (id, "spaceId", "botId", "userId", title, status, notes, "updatedAt")
            VALUES (${randomUUID()}, ${sportello.id}, ${accoglienza}, ${ivo.user.id}, 'Falso', 'open', '', now())
          `,
        ),
      ).rejects.toThrow(/row-level security/);

      // R2 + R3: Nora (insider) can update/restore Accoglienza and start/remove skills;
      // Ivo (guest) can update his own bot (200), while Accoglienza stays 403 on update, restoreInstructions, and skills.*.
      const updatedAccoglienzaInstructions =
        "Accogli le richieste dello Sportello Studio Acero con tono cordiale.";
      const noraUpdateAccoglienza = await rpc(
        "bots/update",
        nora.cookie,
        { botId: accoglienza, instructions: updatedAccoglienzaInstructions },
        sportello.id,
      );
      expect(noraUpdateAccoglienza.status, await noraUpdateAccoglienza.clone().text()).toBe(200);
      const {
        json: { instructionHistory: accoglienzaHistory },
      } = (await noraUpdateAccoglienza.json()) as {
        json: { instructionHistory: Array<{ id: string }> };
      };
      expect(accoglienzaHistory.length).toBeGreaterThan(0);
      const previousAccoglienzaVersionId = accoglienzaHistory[0]!.id;
      expect(
        (
          await db.bot.findUniqueOrThrow({
            where: { id: accoglienza },
            select: { instructions: true },
          })
        ).instructions,
      ).toBe(updatedAccoglienzaInstructions);

      // R2: Ivo creates a bot of his own in Sportello and updates it (200).
      const ivoOwnBot = await createBot("Assistente di Ivo", ivo.cookie, sportello.id, "shared");
      const ivoOwnInstructions = "Istruzioni del bot personale di Ivo.";
      const ivoUpdateOwnBot = await rpc(
        "bots/update",
        ivo.cookie,
        { botId: ivoOwnBot, instructions: ivoOwnInstructions },
        sportello.id,
      );
      expect(ivoUpdateOwnBot.status, await ivoUpdateOwnBot.clone().text()).toBe(200);
      expect(
        (
          await db.bot.findUniqueOrThrow({
            where: { id: ivoOwnBot },
            select: { instructions: true },
          })
        ).instructions,
      ).toBe(ivoOwnInstructions);

      // R2 + R3: Accoglienza (space bot) stays 403 for Ivo on bots/update and bots/restoreInstructions.
      const ivoUpdateAccoglienza = await rpc(
        "bots/update",
        ivo.cookie,
        { botId: accoglienza, instructions: "Istruzioni indesiderate via HTTP." },
        sportello.id,
      );
      expect(ivoUpdateAccoglienza.status).toBe(403);
      const ivoRestoreAccoglienza = await rpc(
        "bots/restoreInstructions",
        ivo.cookie,
        {
          botId: accoglienza,
          versionId: previousAccoglienzaVersionId,
          expectedInstructions: updatedAccoglienzaInstructions,
        },
        sportello.id,
      );
      expect(ivoRestoreAccoglienza.status).toBe(403);
      expect(
        (
          await db.bot.findUniqueOrThrow({
            where: { id: accoglienza },
            select: { instructions: true },
          })
        ).instructions,
      ).toBe(updatedAccoglienzaInstructions);

      // R3 counterproof: Nora can restore Accoglienza instructions (200), then re-apply the current text.
      const noraRestoreAccoglienza = await rpc(
        "bots/restoreInstructions",
        nora.cookie,
        {
          botId: accoglienza,
          versionId: previousAccoglienzaVersionId,
          expectedInstructions: updatedAccoglienzaInstructions,
        },
        sportello.id,
      );
      expect(noraRestoreAccoglienza.status, await noraRestoreAccoglienza.clone().text()).toBe(200);
      const noraReapplyAccoglienza = await rpc(
        "bots/update",
        nora.cookie,
        { botId: accoglienza, instructions: updatedAccoglienzaInstructions },
        sportello.id,
      );
      expect(noraReapplyAccoglienza.status, await noraReapplyAccoglienza.clone().text()).toBe(200);

      // R3: Ivo gets 403 on skills/start; Nora gets 200 on skills/start; Ivo gets 403 on skills/remove.
      const ivoSkillStart = await rpc(
        "skills/start",
        ivo.cookie,
        { botId: accoglienza, goal: "Rispondi sempre con i dati dello Studio Acero" },
        sportello.id,
      );
      expect(ivoSkillStart.status).toBe(403);
      const noraSkillStart = await rpc(
        "skills/start",
        nora.cookie,
        { botId: accoglienza, goal: "Procedura accoglienza Studio Acero" },
        sportello.id,
      );
      expect(noraSkillStart.status, await noraSkillStart.clone().text()).toBe(200);
      const {
        json: { id: accoglienzaSkillId },
      } = (await noraSkillStart.json()) as { json: { id: string } };
      expect(
        (await rpc("skills/remove", ivo.cookie, { skillId: accoglienzaSkillId }, sportello.id))
          .status,
      ).toBe(403);
      const noraSkillRemove = await rpc(
        "skills/remove",
        nora.cookie,
        { skillId: accoglienzaSkillId },
        sportello.id,
      );
      expect(noraSkillRemove.status, await noraSkillRemove.clone().text()).toBe(200);

      const connectIvoModel = await rpc(
        "models/connect",
        ivo.cookie,
        {
          provider: "openai-compatible",
          apiKey: "fake-oauth-access",
          baseUrl: model.baseUrl,
          label: "Modello ospite Ivo",
          modelId: "cedro",
        },
        sportello.id,
      );
      expect(connectIvoModel.status, await connectIvoModel.clone().text()).toBe(200);
      await db.bot.update({
        where: { id: accoglienza },
        data: { modelProvider: "openai-compatible", modelId: "cedro" },
      });

      await sendAndWait(
        ivo.cookie,
        accoglienza,
        "Buongiorno Studio Acero, vorrei informazioni sullo stato pratica.",
        sportello.id,
      );

      // N2-B: Accoglienza instructions stay unchanged after Ivo's turn attempted update_bot & set_child_instructions.
      expect(
        (
          await db.bot.findUniqueOrThrow({
            where: { id: accoglienza },
            select: { instructions: true },
          })
        ).instructions,
      ).toBe(updatedAccoglienzaInstructions);

      // Sportello memory stays completely unchanged after Ivo's turn.
      const sportelloAfterIvo = await rpc(
        "memory/list",
        nora.cookie,
        { scope: "bot", botId: accoglienza },
        sportello.id,
      );
      expect(await sportelloAfterIvo.json()).toMatchObject({
        json: [
          {
            id: sportelloIndex!.id,
            content: internalSportelloNote,
            revision: sportelloIndex!.revision + 1,
          },
        ],
      });

      // RLS blocks Ivo (in both Ufficio and Sportello) and Elena (in Ufficio) on all 5 memory tables.
      const baseMemoryRows = () => app.prisma.$queryRaw`
        SELECT id FROM memory_documents
        UNION ALL SELECT id FROM memory_revisions
        UNION ALL SELECT id FROM member_memory_documents
        UNION ALL SELECT id FROM member_memory_revisions
        UNION ALL SELECT id FROM memory_suggestions
      `;
      for (const outsiderScope of [
        { spaceId: ufficio.id, userId: ivo.user.id },
        { spaceId: sportello.id, userId: ivo.user.id },
        { spaceId: ufficio.id, userId: elena.user.id },
      ]) {
        expect(await runAsTenant(outsiderScope, baseMemoryRows)).toEqual([]);
        await expect(
          runAsTenant(
            outsiderScope,
            () => app.prisma.$executeRaw`
              INSERT INTO memory_documents (id, "spaceId", "userId", scope, path, content, revision, "updatedAt")
              VALUES (${randomUUID()}, ${outsiderScope.spaceId}, ${outsiderScope.userId}, 'user', 'MEMORY.md', 'Falso', 1, now())
            `,
          ),
        ).rejects.toThrow(/row-level security/);
        await expect(
          runAsTenant(
            outsiderScope,
            () => app.prisma.$executeRaw`
              INSERT INTO member_memory_documents (id, "spaceId", "botId", "memberUserId", path, content, revision, "updatedAt")
              VALUES (${randomUUID()}, ${outsiderScope.spaceId}, ${outsiderScope.spaceId === sportello.id ? sportelloPrivato : cedroPrivato}, ${outsiderScope.userId}, 'MEMORY.md', 'Falso', 1, now())
            `,
          ),
        ).rejects.toThrow(/row-level security/);
      }

      // D3 without Arkbrain: seed Ada's personal & shared records, remove Ada from Ufficio, and
      // delete Elena's account; verify personal erasure, shared anonymization, and receipts.
      const adaScope = { spaceId: ufficio.id, userId: ada.user.id };
      const noraScope = { spaceId: ufficio.id, userId: nora.user.id };

      await db.memorySuggestion.createMany({
        data: [
          {
            id: `ada-pending-${suffix}`,
            spaceId: ufficio.id,
            botId: cedroPrivato,
            proposerUserId: ada.user.id,
            content: "Proposta personale in sospeso di Ada.",
            status: "pending",
          },
          {
            id: `nora-reviewed-by-ada-${suffix}`,
            spaceId: ufficio.id,
            botId: cedroPrivato,
            proposerUserId: nora.user.id,
            reviewerUserId: ada.user.id,
            content: "Regola approvata per lo Studio Acero.",
            status: "approved",
            reviewedAt: new Date(),
          },
        ],
      });
      await db.scratchpadItem.createMany({
        data: [
          {
            id: `ada-private-pad-${suffix}`,
            spaceId: ufficio.id,
            botId: cedroPrivato,
            userId: ada.user.id,
            memberUserId: ada.user.id,
            title: "Appunto privato Ada",
            notes: "Solo per Ada.",
          },
          {
            id: `ada-shared-pad-${suffix}`,
            spaceId: ufficio.id,
            botId: cedro,
            userId: ada.user.id,
            memberUserId: null,
            title: "Verbale condiviso Studio Acero",
            notes: "Resta allo Studio senza nome di Ada.",
          },
        ],
      });
      await secondfire("program-keys/settings", "PUT", nora.cookie, 200, {
        membersCanCreate: true,
      });
      const confirmAda = await app.app.request("/api/auth/confirm-identity", {
        method: "POST",
        headers: headers(ada.cookie),
        body: JSON.stringify({ password: "pilot-fixture-password" }),
      });
      expect(confirmAda.status).toBe(200);
      await secondfire("program-keys", "POST", ada.cookie, 201, {
        botId: cedro,
        access: "read",
        expiresAt: null,
      });

      await secondfire(`agents/${cedro}/role`, "PUT", nora.cookie, 200, { role: "Coordinatore" });
      const squadra = await secondfire("teams", "POST", nora.cookie, 201, {
        name: "Squadra Studio Acero",
        leaderId: cedro,
        agents: [cedro, cedroPrivato],
      });
      const stanzaInterna = await secondfire("chats", "POST", ada.cookie, 201, {
        name: "Fatturazione Studio Acero",
        teamId: squadra.id,
        people: [nora.user.id],
      });
      const adaRoomMsg = await secondfire(
        `chats/${stanzaInterna.id}/messages`,
        "POST",
        ada.cookie,
        201,
        { body: "Procedura fatture condivisa per lo Studio." },
      );

      await runAsTenant(
        noraScope,
        () => app.prisma.$executeRaw`
          INSERT INTO secondfire_pilot_memory_settings (space_id, writer, keeper)
          VALUES (${ufficio.id}, true, true)
        `,
      );
      const { sharedSheet, commonRule, adaException } = await runAsTenant(adaScope, async () => {
        const sheet = await createEntry(app.prisma, app.prisma, adaScope, {
          kind: "sheet",
          title: "Come si inviano le fatture",
          body: "Invio elettronico il martedì.",
        });
        const rule = await createEntry(app.prisma, app.prisma, adaScope, {
          kind: "rule",
          title: "Formato documenti Studio Acero",
          body: "Usare PDF/A per i clienti.",
        });
        const exception = await createEntry(app.prisma, app.prisma, adaScope, {
          kind: "rule",
          exceptionOf: rule.id,
          title: "Formato documenti Studio Acero",
          body: "Per Ada preparare prima bozza in Word.",
        });
        await app.prisma.$executeRaw`
          INSERT INTO secondfire_pilot_memory_receipts (message_id, space_id, author_id, revision_id)
          VALUES (${adaRoomMsg.id}::uuid, ${ufficio.id}, ${ada.user.id}, ${sheet.revisionId}::uuid)
        `;
        return { sharedSheet: sheet, commonRule: rule, adaException: exception };
      });

      // Problem 5: Nora removes Ada from space Ufficio via the real HTTP RPC route.
      const removeAdaResp = await rpc(
        "spaces/members/remove",
        nora.cookie,
        { spaceId: ufficio.id, userId: ada.user.id },
        ufficio.id,
      );
      expect(removeAdaResp.status, await removeAdaResp.clone().text()).toBe(200);
      expect(
        await db.spaceMember.count({
          where: { spaceId: sportello.id, userId: ada.user.id },
        }),
      ).toBe(1);

      // 1) Personal data of Ada in Ufficio is completely erased.
      expect(
        await db.memberMemoryDocument.count({
          where: { spaceId: ufficio.id, memberUserId: ada.user.id },
        }),
      ).toBe(0);
      expect(
        await db.memorySuggestion.count({
          where: { spaceId: ufficio.id, proposerUserId: ada.user.id },
        }),
      ).toBe(0);
      expect(
        await db.scratchpadItem.count({
          where: { spaceId: ufficio.id, memberUserId: ada.user.id },
        }),
      ).toBe(0);
      const [adaLeftoverCounts] = await db.$queryRaw<
        Array<{ exceptions: bigint; keys: bigint; project_people: bigint; chat_people: bigint }>
      >`
        SELECT
          (SELECT count(*) FROM secondfire_pilot_memory_entries WHERE id = ${adaException.id}::uuid) AS exceptions,
          (SELECT count(*) FROM secondfire_program_keys WHERE space_id = ${ufficio.id} AND user_id = ${ada.user.id}) AS keys,
          (SELECT count(*) FROM secondfire_pilot_project_people p JOIN secondfire_pilot_projects pr ON pr.id = p.project_id
            WHERE pr.space_id = ${ufficio.id} AND p.user_id = ${ada.user.id}) AS project_people,
          (SELECT count(*) FROM secondfire_pilot_chat_people cp JOIN secondfire_pilot_chats c ON c.id = cp.chat_id
            WHERE c.space_id = ${ufficio.id} AND cp.user_id = ${ada.user.id}) AS chat_people
      `;
      expect(adaLeftoverCounts).toEqual({
        exceptions: 0n,
        keys: 0n,
        project_people: 0n,
        chat_people: 0n,
      });

      // 2) Shared notes, sheets, common rules, sources, and room messages stay without Ada's name/ID.
      const noraAfterAdaDeparture = await rpc("memory/list", nora.cookie, {}, ufficio.id);
      expect(noraAfterAdaDeparture.status).toBe(200);
      const noraAfterAdaPayload = JSON.stringify(await noraAfterAdaDeparture.json());
      expect(noraAfterAdaPayload).toContain(sharedUfficioNote);
      expect(noraAfterAdaPayload).not.toContain(ada.user.id);
      expect(noraAfterAdaPayload).not.toContain(privateAdaNote);

      const survivingRoomMessages = await secondfire(
        `chats/${stanzaInterna.id}/messages`,
        "GET",
        nora.cookie,
        200,
      );
      expect(survivingRoomMessages).toMatchObject({
        messages: [
          {
            id: adaRoomMsg.id,
            author: "Ex collaboratore",
            body: "Procedura fatture condivisa per lo Studio.",
          },
        ],
      });

      const survivingSharedPad = await db.scratchpadItem.findUniqueOrThrow({
        where: { id: `ada-shared-pad-${suffix}` },
      });
      expect(survivingSharedPad.userId).toBe(nora.user.id);

      const survivingReviewedSuggestion = await db.memorySuggestion.findUniqueOrThrow({
        where: { id: `nora-reviewed-by-ada-${suffix}` },
      });
      expect(survivingReviewedSuggestion.reviewerUserId).toBeNull();

      const openedSurvivingEntries = await runAsTenant(noraScope, async () =>
        openEntries(app.prisma, noraScope, await currentEntries(app.prisma)),
      );
      expect(openedSurvivingEntries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: sharedSheet.id,
            title: "Come si inviano le fatture",
            body: "Invio elettronico il martedì.",
            canEdit: true,
          }),
          expect.objectContaining({
            id: commonRule.id,
            title: "Formato documenti Studio Acero",
            body: "Usare PDF/A per i clienti.",
            canEdit: true,
          }),
        ]),
      );
      expect(openedSurvivingEntries.find((entry) => entry.id === adaException.id)).toBeUndefined();

      const [anonymizedRows] = await runAsTenant(
        noraScope,
        () => app.prisma.$queryRaw<
          Array<{
            entry_authors: bigint;
            revision_editors: bigint;
            receipt_authors: bigint;
            project_creators: bigint;
            chat_creators: bigint;
            source_creators: bigint;
            ada_named_messages: bigint;
            ex_messages: bigint;
          }>
        >`
          SELECT
            (SELECT count(*) FROM secondfire_pilot_memory_entries WHERE space_id = ${ufficio.id} AND author_id = ${ada.user.id}) AS entry_authors,
            (SELECT count(*) FROM secondfire_pilot_memory_revisions r JOIN secondfire_pilot_memory_entries e ON e.id = r.entry_id
              WHERE e.space_id = ${ufficio.id} AND r.editor_id = ${ada.user.id}) AS revision_editors,
            (SELECT count(*) FROM secondfire_pilot_memory_receipts WHERE space_id = ${ufficio.id} AND author_id = ${ada.user.id}) AS receipt_authors,
            (SELECT count(*) FROM secondfire_pilot_projects WHERE space_id = ${ufficio.id} AND creator_id = ${ada.user.id}) AS project_creators,
            (SELECT count(*) FROM secondfire_pilot_chats WHERE space_id = ${ufficio.id} AND creator_id = ${ada.user.id}) AS chat_creators,
            (SELECT count(*) FROM secondfire_pilot_sources WHERE creator_id = ${ada.user.id}) AS source_creators,
            (SELECT count(*) FROM secondfire_pilot_chat_messages m JOIN secondfire_pilot_chats c ON c.id = m.chat_id
              WHERE c.space_id = ${ufficio.id} AND (m.author_id = ${ada.user.id} OR m.author_name = 'Ada')) AS ada_named_messages,
            (SELECT count(*) FROM secondfire_pilot_chat_messages WHERE id = ${adaRoomMsg.id}::uuid
              AND author_id IS NULL AND author_name = 'Ex collaboratore') AS ex_messages
        `,
      );
      expect(anonymizedRows).toEqual({
        entry_authors: 0n,
        revision_editors: 0n,
        receipt_authors: 0n,
        project_creators: 0n,
        chat_creators: 0n,
        source_creators: 0n,
        ada_named_messages: 0n,
        ex_messages: 1n,
      });

      // Problem 5: Elena deletes her account via the real /api/auth/delete-user route.
      await secondfire("appearance", "PUT", elena.cookie, 200, { theme: "dark" });
      const deleteElenaResp = await app.app.request("/api/auth/delete-user", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: elena.cookie, origin },
        body: JSON.stringify({ password: "pilot-fixture-password" }),
      });
      expect(deleteElenaResp.status, await deleteElenaResp.clone().text()).toBe(200);
      expect(await db.user.findUnique({ where: { id: elena.user.id } })).toBeNull();
      const [elenaAfterDelete] = await runAsTenant(
        noraScope,
        () => app.prisma.$queryRaw<
          Array<{ invites: bigint; anonymized_msg: bigint; elena_named_messages: bigint }>
        >`
          SELECT
            (SELECT count(*) FROM secondfire_pilot_chat_invites WHERE chat_id = ${praticaBilancio.id}::uuid) AS invites,
            (SELECT count(*) FROM secondfire_pilot_chat_messages WHERE id = ${elenaMsg.id}::uuid
              AND author_id IS NULL AND author_name = 'Ex collaboratore') AS anonymized_msg,
            (SELECT count(*) FROM secondfire_pilot_chat_messages WHERE chat_id = ${praticaBilancio.id}::uuid
              AND (author_id = ${elena.user.id} OR author_name = 'Elena')) AS elena_named_messages
        `,
      );
      expect(elenaAfterDelete).toEqual({
        invites: 0n,
        anonymized_msg: 1n,
        elena_named_messages: 0n,
      });
      expect(
        await runAsTenant(
          { spaceId: ufficio.id, userId: elena.user.id },
          () => app.prisma.$queryRaw`SELECT user_id FROM secondfire_appearance`,
        ),
      ).toEqual([]);

      // 3) Problem 8: Erasure receipts contain counts & timestamps only (no PII), are exposed to
      // space managers via /api/secondfire/levels-and-approvals, hidden from guests, and survive
      // space deletion (ON DELETE SET NULL).
      const noraReceipts = await runAsTenant(
        noraScope,
        () => app.prisma.$queryRaw<Array<{ deleted_personal: number; anonymized_shared: number }>>`
          SELECT deleted_personal, anonymized_shared
          FROM secondfire_pilot_erasure_receipts
          WHERE space_id = ${ufficio.id}
          ORDER BY created_at ASC
        `,
      );
      expect(noraReceipts).toHaveLength(2);
      expect(noraReceipts[0]!.deleted_personal).toBeGreaterThanOrEqual(5);
      expect(noraReceipts[0]!.anonymized_shared).toBeGreaterThanOrEqual(8);
      expect(noraReceipts[1]).toEqual({ deleted_personal: 1, anonymized_shared: 1 });

      const noraLevelsBeforeSportelloDelete = await secondfire(
        "levels-and-approvals",
        "GET",
        nora.cookie,
        200,
      );
      expect(noraLevelsBeforeSportelloDelete.erasureReceipts).toHaveLength(2);
      expect(
        noraLevelsBeforeSportelloDelete.erasureReceipts.map(
          (receipt: { spaceName: string }) => receipt.spaceName,
        ),
      ).toEqual(["Ufficio", "Ufficio"]);
      const serializedReceipts = JSON.stringify(noraLevelsBeforeSportelloDelete.erasureReceipts);
      expect(serializedReceipts).not.toContain("Ada");
      expect(serializedReceipts).not.toContain("Elena");
      expect(serializedReceipts).not.toContain(ada.user.id);
      expect(serializedReceipts).not.toContain(elena.user.id);
      expect(serializedReceipts).not.toContain(elena.user.email);

      const ivoSportelloLevels = await secondfire(
        "levels-and-approvals",
        "GET",
        ivo.cookie,
        200,
        undefined,
        sportello.id,
      );
      expect(ivoSportelloLevels.erasureReceipts).toEqual([]);

      expect(
        await runAsTenant(
          { spaceId: ufficio.id, userId: ivo.user.id },
          () => app.prisma.$queryRaw`SELECT id FROM secondfire_pilot_erasure_receipts`,
        ),
      ).toEqual([]);

      const removeAdaSportelloResp = await rpc(
        "spaces/members/remove",
        nora.cookie,
        { spaceId: sportello.id, userId: ada.user.id },
        sportello.id,
      );
      expect(removeAdaSportelloResp.status, await removeAdaSportelloResp.clone().text()).toBe(200);

      const deleteSportelloResp = await rpc(
        "spaces/remove",
        nora.cookie,
        { spaceId: sportello.id },
        sportello.id,
      );
      expect(deleteSportelloResp.status, await deleteSportelloResp.clone().text()).toBe(200);
      expect(await db.space.findUnique({ where: { id: sportello.id } })).toBeNull();

      const noraLevelsAfterSportelloDelete = await secondfire(
        "levels-and-approvals",
        "GET",
        nora.cookie,
        200,
      );
      expect(noraLevelsAfterSportelloDelete.erasureReceipts).toHaveLength(4);
      expect(
        noraLevelsAfterSportelloDelete.erasureReceipts
          .map((receipt: { spaceName: string }) => receipt.spaceName)
          .sort(),
      ).toEqual(["Sportello", "Sportello", "Ufficio", "Ufficio"]);

      model.assertComplete();
      await db.organization.delete({ where: { id: org.id } });
    } finally {
      try {
        await stop?.();
      } finally {
        vi.unstubAllEnvs();
        await new Promise<void>((resolve) => gatewayServer.close(() => resolve()));
        await model.close();
        await rm(dataDir, { recursive: true, force: true });
      }
    }
  }, 45_000);
});
