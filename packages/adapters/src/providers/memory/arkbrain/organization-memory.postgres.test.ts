import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { AdapterContext, AgentRunRequest, AgentRuntime } from "@secondfire/adapter-kit";
import {
  clearThread,
  createDb,
  createOwnSpace,
  createRepos,
  LeaseHeldError,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import {
  assertPilotThreadExportAllowed,
  pilotRunHasRestrictedData,
  pilotRuntimeWithPermissions,
} from "@secondfire/secondfire/data-levels";
import {
  createSecondfireEntry,
  listSecondfireEntries,
  reviewDuplicates,
} from "@secondfire/secondfire/memory/arkbrain-secondfire-memory";
import { expect, it, vi } from "vitest";
import * as z from "zod";
import { loadAgentMemory } from "../../../memory/memory-context.js";
import { stampMemoryEntry } from "../../../memory/memory-expiry.js";
import { SpaceMemoryProviderResolver } from "../../../memory/memory-provider-factory.js";
import { PostgresRealtimeFanout } from "../../../notifications/realtime.js";
import type { ExecutorDeps } from "../../../runs/executor/executor-deps.js";
import { notifyRun } from "../../../runs/lifecycle/run-notifications.js";
import { EncryptedSecretStore } from "../../../secrets/secrets.js";
import { withArkbrainAccess } from "./arkbrain-access.js";
import { ArkbrainRequestError, arkbrainClient } from "./arkbrain-client.js";
import { purgeEvents } from "./arkbrain-event-purges.js";
import { deleteArkbrainSpace, eraseArkbrainAccount } from "./arkbrain-lifecycle.js";
import { ArkbrainMemoryStore } from "./arkbrain-memory-store.js";
import { organizationDocuments } from "./arkbrain-workspace-documents.js";
import { loadMemoryCredential, spaceMemoryConnection } from "./organization-memory.js";
import {
  changeOrganizationMemory,
  organizationMemorySettings,
} from "./organization-memory-settings.js";
import { startOrganizationMemorySync, syncOrganizationMemory } from "./organization-memory-sync.js";
import {
  arkbrainConsentSettings,
  changeArkbrainConsent,
  requestArkbrainConsent,
} from "./secondfire-arkbrain-consent.js";
import { arkbrainArchive } from "./secondfire-arkbrain-download.js";
import { assertStudioAceroBatches } from "./secondfire-arkbrain-purge.postgres-fixture.js";

const url = process.env.SECONDFIRE_TEST_ARKBRAIN_URL ?? process.env.KOALA_TEST_ARKBRAIN_URL;
const keyFile =
  process.env.SECONDFIRE_TEST_ARKBRAIN_KEY_FILE ?? process.env.KOALA_TEST_ARKBRAIN_KEY_FILE;
const enabled =
  process.env.VERIFY_DATABASE === "1" &&
  (process.env.SECONDFIRE_PILOT_VERIFY ?? process.env.KOALA_PILOT_VERIFY) === "1";

it.skipIf(!enabled || !url || !keyFile)(
  "synchronizes Studio Acero against local Arkbrain with the PostgreSQL app login",
  async () => {
    const db = createDb(process.env.DATABASE_URL!);
    const prisma = db.prisma;
    const realtime = new PostgresRealtimeFanout({
      connectionString: process.env.DATABASE_URL!,
      publisher: db.pool,
    });
    const secrets = new EncryptedSecretStore(randomUUID());
    const deps = { prisma, secrets };
    const org = randomUUID();
    const office = randomUUID();
    const desk = randomUUID();
    const nora = randomUUID();
    const ada = randomUUID();
    const ivo = randomUUID();
    const owner = { spaceId: office, userId: nora };
    const member = { spaceId: office, userId: ada };
    const key = (await readFile(keyFile!, "utf8")).trim();
    vi.stubEnv("KOALA_PILOT", "1");
    const arkbrainOrigin = new URL(url!).origin;
    vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", arkbrainOrigin);
    const directory = <T>(work: () => Promise<T>) => runAsSystem("Studio Acero fixture", work);
    const consented = new Set<string>();
    let grantFixtureConsents = false;
    const sync = async () => {
      await syncOrganizationMemory(deps, org);
      if (!grantFixtureConsents) return;
      const agents = await directory(
        () => prisma.$queryRaw<{ id: string; userId: string; spaceId: string }[]>`
        SELECT a.remote_id AS id, a.user_id AS "userId", a.space_id AS "spaceId"
        FROM secondfire_organization_memory_links a
        JOIN secondfire_organization_memory_links p ON p.organization_id = a.organization_id
          AND p.user_id = a.user_id AND p.kind = 'person'
        WHERE a.organization_id = ${org} AND a.kind LIKE '%:external' AND p.secret_id IS NOT NULL
          AND secondfire_memory_role(a.space_id, a.user_id) IS NOT NULL
      `,
      );
      for (const { id, ...actor } of agents) {
        if (consented.has(id)) continue;
        await directory(() => requestArkbrainConsent(prisma, actor, id, null));
        await changeArkbrainConsent(deps, actor, { id, grant: true }, new AbortController().signal);
        consented.add(id);
      }
    };
    try {
      await directory(async () => {
        await prisma.organization.create({
          data: { id: org, name: "Studio Acero", slug: org, createdAt: new Date() },
        });
        await prisma.space.createMany({
          data: [
            { id: office, organizationId: org, name: "Ufficio", isDefault: true },
            { id: desk, organizationId: org, name: "Sportello" },
          ],
        });
        for (const [userId, name, role] of [
          [nora, "Nora", "owner"],
          [ada, "Ada", "member"],
          [ivo, "Ivo", "guest"],
        ]) {
          await prisma.user.create({
            data: { id: userId!, name: name!, email: `${userId}@example.test` },
          });
          await prisma.member.create({
            data: {
              id: randomUUID(),
              userId: userId!,
              organizationId: org,
              role: role!,
              createdAt: new Date(),
            },
          });
        }
        for (const [spaceId, userId, role] of [
          [office, nora, "owner"],
          [office, ada, "member"],
          [desk, ivo, "guest"],
        ]) {
          await prisma.spaceMember.upsert({
            where: { spaceId_userId: { spaceId: spaceId!, userId: userId! } },
            create: {
              id: randomUUID(),
              spaceId: spaceId!,
              userId: userId!,
              role: role!,
              organizationId: org,
              createdAt: new Date(),
            },
            update: { role: role! },
          });
        }
      });
      const resolve = new SpaceMemoryProviderResolver(prisma, secrets);
      expect(await resolve.resolve(office)).toBeNull();
      await expect(
        changeOrganizationMemory(deps, member, { action: "connect", baseUrl: url!, key }),
      ).rejects.toThrow("owner");
      await changeOrganizationMemory(deps, owner, { action: "connect", baseUrl: url!, key });
      expect((await spaceMemoryConnection(prisma, office))?.settings.enclave_allowed).toBe(true);
      const setSavedEnclave = (allowed: boolean) =>
        directory(
          () => prisma.$executeRaw`
            UPDATE secondfire_organization_memory_connections
            SET settings = jsonb_set(settings, '{enclave_allowed}', to_jsonb(${allowed}::boolean))
            WHERE organization_id = ${org}
          `,
        );
      await setSavedEnclave(false);
      await sync();
      const provider = (await resolve.resolve(office))!.provider;
      const context = {
        ...member,
        signal: new AbortController().signal,
        operationId: "cedro",
        traceId: "cedro",
      };
      const search = {
        query: "preventivo Acero",
        scope: "shared" as const,
        botId: "cedro",
        limit: 3,
      };
      await expect(
        provider.recall(search, { ...context, modelLocation: "local" }),
      ).resolves.toEqual({ ok: true, value: [] });
      await expect(
        provider.recall(search, { ...context, modelLocation: "enclave" }),
      ).resolves.toMatchObject({ ok: false });
      // An already-synced directory can predate enclave keys.
      await setSavedEnclave(true);
      await sync();
      await expect(
        provider.recall(search, { ...context, modelLocation: "enclave" }),
      ).resolves.toEqual({ ok: true, value: [] });
      await expect(arkbrainConsentSettings(deps, member)).resolves.toMatchObject({ grants: [] });
      await expect(provider.recall(search, context)).resolves.toEqual({
        ok: false,
        error: "MEMORY_CONSENT_REQUIRED",
      });
      const { grants } = await arkbrainConsentSettings(deps, member);
      expect(grants).toEqual([{ id: expect.any(String), room: "shared", state: "requested" }]);
      const consentId = grants[0]!.id;
      await expect(
        changeArkbrainConsent(deps, owner, { id: consentId, grant: true }, context.signal),
      ).rejects.toMatchObject({ kind: "NOT_FOUND" });
      await changeArkbrainConsent(deps, member, { id: consentId, grant: true }, context.signal);
      await expect(provider.recall(search, context)).resolves.toEqual({ ok: true, value: [] });
      await expect(arkbrainConsentSettings(deps, member)).resolves.toMatchObject({
        grants: [{ state: "granted" }],
      });
      await changeArkbrainConsent(deps, member, { id: consentId, grant: false }, context.signal);
      await expect(provider.recall(search, context)).resolves.toMatchObject({
        ok: false,
        error: "MEMORY_CONSENT_REQUIRED",
      });
      await expect(arkbrainConsentSettings(deps, member)).resolves.toMatchObject({
        grants: [{ state: "withdrawn" }],
      });
      await changeArkbrainConsent(deps, member, { id: consentId, grant: true }, context.signal);
      consented.add(consentId);
      grantFixtureConsents = true;
      await sync();

      await expect(
        arkbrainArchive(deps, member, "organization", context.signal),
      ).rejects.toMatchObject({ kind: "FORBIDDEN" });
      const archive = async (actor: typeof owner, scope: "organization" | "person") => {
        const files: { path: string; data: unknown }[] = [];
        for await (const file of await arkbrainArchive(deps, actor, scope, context.signal))
          files.push(file);
        return files;
      };
      const ownerArchive = await archive(owner, "organization");
      expect(ownerArchive.filter(({ path }) => path.startsWith("spaces/"))).toHaveLength(2);
      expect(ownerArchive.filter(({ path }) => path.startsWith("people/"))).toHaveLength(3);
      const personalArchive = await archive(member, "person");
      const [person] = await directory(
        () => prisma.$queryRaw<{ id: string }[]>`
        SELECT remote_id AS id FROM secondfire_organization_memory_links
        WHERE organization_id = ${org} AND kind = 'person' AND user_id = ${ada}
      `,
      );
      expect(personalArchive).toEqual([
        { path: "person.json", data: expect.objectContaining({ person_id: person?.id }) },
      ]);
      await expect(provider.recall(search, context)).resolves.toEqual({ ok: true, value: [] });
      await expect(
        provider.recall(search, { ...context, privateMemberUserId: ada }),
      ).resolves.toEqual({ ok: true, value: [] });
      await expect(
        provider.recall(search, { ...context, privateMemberUserId: nora }),
      ).resolves.toMatchObject({ ok: false });
      await expect(provider.recall(search, { ...context, spaceId: desk })).resolves.toMatchObject({
        ok: false,
      });
      const deskProvider = (await resolve.resolve(desk))!.provider;
      const guestContext = { ...context, spaceId: desk, userId: ivo };
      const agentLinks = () =>
        directory(
          () => prisma.$queryRaw<
            {
              space_id: string;
              user_id: string;
              kind: string;
              remote_id: string;
              secret_id: string;
            }[]
          >`
            SELECT space_id, user_id, kind, remote_id, secret_id
            FROM secondfire_organization_memory_links WHERE organization_id = ${org} AND secret_id IS NOT NULL AND kind LIKE '%:%'
            ORDER BY space_id, user_id, kind
          `,
        );
      const originalAgents = await agentLinks();
      expect(originalAgents).toHaveLength(15);
      expect(new Set(originalAgents.map((agent) => agent.kind.split(":")[1]))).toEqual(
        new Set(["external", "local", "enclave"]),
      );
      await expect(
        directory(
          () => prisma.$queryRaw`
        SELECT DISTINCT applied_state->>'model_location' AS location,
          (applied_state->>'max_sensitivity')::int AS clearance
        FROM secondfire_organization_memory_links
        WHERE organization_id = ${org} AND secret_id IS NOT NULL AND kind LIKE '%:%'
      `,
        ),
      ).resolves.toEqual(
        expect.arrayContaining([
          { location: "external", clearance: 2 },
          { location: "local", clearance: null },
          { location: "enclave", clearance: null },
        ]),
      );
      await expect(
        provider.recall(search, { ...context, modelLocation: "local" }),
      ).resolves.toMatchObject({ ok: true });
      const adminSearch = await fetch(`${url}/v1/search`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ query: "Acero" }),
      });
      expect(adminSearch.status).toBe(403);
      await expect(adminSearch.json()).resolves.toMatchObject({ code: "admin_key_not_allowed" });
      expect(
        (await fetch(`${url}/mcp`, { headers: { authorization: `Bearer ${key}` } })).status,
      ).toBe(403);

      const ownerContext = { ...context, userId: nora };
      const bot = await runAsTenant(owner, () =>
        createRepos(prisma).createBot(
          { ...owner, email: "nora@example.test", isDeploymentOwner: false },
          { name: "Cedro", description: "", instructions: "", notifyOnFinish: false },
        ),
      );
      await sync();
      const connection = (await spaceMemoryConnection(prisma, office))!;
      const notes = new ArkbrainMemoryStore(prisma, secrets, connection);
      const index = { scope: "bot" as const, botId: bot.id, path: "MEMORY.md" };
      const [seed] = (await notes.read(index, context)).documents;
      expect(seed?.content).toContain("Cedro");
      await expect(
        directory(() => prisma.memoryDocument.count({ where: { botId: bot.id } })),
      ).resolves.toBe(0);
      await notes.commit(
        { ...index, content: "Remember the PDF checklist.", expectedRevision: seed!.revision },
        context,
      );
      const [updated] = (await notes.read(index, ownerContext)).documents;
      expect(updated?.content).toBe("Remember the PDF checklist.");
      await expect(
        notes.commit({ ...index, content: "x".repeat(65_537) }, context),
      ).rejects.toMatchObject({
        code: "MEMORY_DOCUMENT_TOO_LARGE",
      });
      await expect(
        notes.commit(
          { ...index, path: "redacted.md", content: "Password: invented-secret-839105" },
          context,
        ),
      ).resolves.toMatchObject({ masked: true, content: "[redacted]" });
      await expect(
        notes.commit(
          { ...index, path: "masked-note.md", content: "La quercia è lontana." },
          context,
        ),
      ).resolves.toMatchObject({ masked: true, content: "[masked]." });
      const fetchNote = globalThis.fetch;
      const tamperNote = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const response = await fetchNote(input, init);
        if (
          init?.method !== "GET" ||
          !/\/v1\/documents\/[^/?]+$/.test(String(input)) ||
          !response.ok
        )
          return response;
        const row = (await response.json()) as { path: string; body: string };
        if (row.path === "masked-note-hash.md") row.body = "Unexpected body.";
        return Response.json(row);
      });
      try {
        await expect(
          notes.commit(
            { ...index, path: "masked-note-hash.md", content: "La quercia è lontana." },
            context,
          ),
        ).rejects.toMatchObject({ name: "MemoryRevisionConflictError" });
      } finally {
        tamperNote.mockRestore();
      }
      expect((await notes.read(index, context)).documents[0]?.revision).toBe(updated?.revision);

      const documents = organizationDocuments(prisma, secrets);
      const tamperRevision = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (input, init) => {
          const response = await fetchNote(input, init);
          if (!String(input).includes("/revisions?before_revision=") || !response.ok)
            return response;
          const rows = (await response.json()) as { body: string }[];
          for (const row of rows) row.body = "Unexpected revision body.";
          return Response.json(rows);
        });
      try {
        await expect(
          documents(
            context,
            (store) =>
              store.write("", {
                scope_id: store.groupScope,
                space_id: store.remoteSpaceId,
                audience: "team",
                path: "masked-sheet.md",
                title: "Test sheet",
                body: "La quercia è lontana.",
                sensitivity: 1,
                sensitivity_ceiling: 1,
              }),
            true,
          ),
        ).rejects.toMatchObject({ code: "MEMORY_REVISION_CONFLICT" });
      } finally {
        tamperRevision.mockRestore();
      }
      const now = {
        spaceId: office,
        userId: ada,
        botId: bot.id,
        threadId: bot.threadId,
        status: "running",
      };
      const run = await directory(async () => {
        const task = await prisma.task.create({
          data: { ...now, prompt: "Read the Acero files." },
        });
        return prisma.run.create({ data: { ...now, taskId: task.id, trigger: "user" } });
      });
      const agent = { ...context, runId: run.id, threadId: run.threadId };
      const restrictedThread = () =>
        runAsTenant(member, () => pilotRunHasRestrictedData(prisma, { threadId: run.threadId }));
      await expect(restrictedThread()).resolves.toBe(false);
      const returnedRestricted = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (input, init) => {
          if (!String(input).endsWith("/v1/search")) return fetchNote(input, init);
          const { scope_id } = JSON.parse(String(init?.body)) as { scope_id: string };
          return Response.json([
            {
              id: randomUUID(),
              text: "Invented private memory.",
              source: "fixture",
              scope_id,
              score: 1,
              occurred_at: new Date().toISOString(),
              sensitivity: 3,
            },
          ]);
        });
      try {
        await expect(
          provider.recall(search, { ...agent, modelLocation: "external" }),
        ).resolves.toEqual({
          ok: false,
          error: "Organization memory is temporarily unavailable.",
        });
        await expect(restrictedThread()).resolves.toBe(true);
      } finally {
        returnedRestricted.mockRestore();
      }
      const event = {
        botId: bot.id,
        botName: "Cedro",
        userName: "Ada",
        conversation: "direct" as const,
        scope: "shared" as const,
        threadId: bot.threadId,
        generation: 0,
        runId: run.id,
        turns: [
          {
            role: "user" as const,
            content: "La quercia è lontana.",
            timestamp: new Date().toISOString(),
          },
        ],
      };
      await expect(provider.retainConversation!(event, agent)).resolves.toMatchObject({
        ok: true,
        notice: "Memory saved, but this agent cannot read it.",
      });
      await expect(provider.retainConversation!(event, agent)).resolves.toMatchObject({
        ok: true,
        notice: "Memory saved, but this agent cannot read it.",
      });
      await expect(
        provider.save(
          {
            botId: bot.id,
            scope: "shared",
            content: "La quercia è lontana.",
            source: { kind: "durable" },
          },
          agent,
        ),
      ).resolves.toMatchObject({
        ok: false,
        error: "Memory was not saved because it contains more sensitive information.",
      });

      const withheld = z.array(z.object({ action: z.string(), event_id: z.uuid().nullable() }));
      const admin = await arkbrainClient(connection, key);
      const remembered = await admin("GET", "/v1/admin/audit", withheld);
      const eventId = remembered.find((row) => row.action === "remember")?.event_id;
      expect(eventId).toBeTruthy();
      await withArkbrainAccess(prisma, secrets, connection, agent, "agent", async (_, client) => {
        await expect(client("GET", `/v1/events/${eventId}`, z.unknown())).rejects.toMatchObject({
          status: 404,
        });
      });
      const adminAudit = await admin("GET", "/v1/admin/audit", withheld);
      expect(adminAudit).toContainEqual({ action: "withheld", event_id: eventId });
      for (const [ctx, credential, visible] of [
        [agent, "human", true],
        [ownerContext, "human", false],
        [agent, "agent", false],
      ] as const) {
        await withArkbrainAccess(
          prisma,
          secrets,
          connection,
          ctx,
          credential,
          async (_, client) => {
            const trail = await client(
              "GET",
              "/v1/audit",
              z.array(z.record(z.string(), z.unknown())),
            );
            expect(trail.some((row) => row.action === "withheld" && row.event_id === eventId)).toBe(
              visible,
            );
            expect(JSON.stringify(trail)).not.toContain("quercia");
          },
        );
      }

      const clearable = {
        ...event,
        threadId: bot.threadId,
        runId: randomUUID(),
        turns: [{ ...event.turns[0]!, content: "Cedro sent the Acero invoice." }],
      };
      const noraEvent = { ...clearable, runId: randomUUID() };
      await expect(provider.retainConversation!(clearable, agent)).resolves.toMatchObject({
        ok: true,
      });
      await expect(
        provider.retainConversation!(noraEvent, { ...agent, userId: nora }),
      ).resolves.toMatchObject({ ok: true });
      const noraHasInvoice = () =>
        provider.recall({ ...search, query: "Cedro sent the Acero invoice" }, ownerContext);
      expect(JSON.stringify(await noraHasInvoice())).toContain("Cedro sent the Acero invoice");
      await withArkbrainAccess(
        prisma,
        secrets,
        connection,
        agent,
        "agent",
        async (access, client) => {
          await expect(client("POST", "/v1/events/purge", z.unknown(), {})).rejects.toMatchObject({
            status: 422,
            code: "filter_required",
          });
          await expect(
            purgeEvents(client, access.group_scope, { threadId: bot.threadId, generation: 0 }),
          ).resolves.toEqual({ deleted: 1, remaining: 0 });
        },
      );
      await expect(provider.retainConversation!(clearable, agent)).resolves.toMatchObject({
        ok: true,
        notice: "This memory was already deleted.",
      });
      expect(JSON.stringify(await noraHasInvoice())).toContain("Cedro sent the Acero invoice");
      const setConnectionStatus = (status: "active" | "migrating" | "migrating_back") =>
        directory(
          () => prisma.$executeRaw`
          UPDATE secondfire_organization_memory_connections SET status = ${status}
          WHERE organization_id = ${org}
        `,
        );
      const queuedChatPurges = () =>
        directory(
          () => prisma.$queryRaw`
          SELECT generation FROM secondfire_arkbrain_event_purges
          WHERE organization_id = ${org} AND thread_id = ${bot.threadId} ORDER BY generation
        `,
        );
      for (const [generation, status] of (["migrating", "migrating_back"] as const).entries()) {
        await setConnectionStatus(status);
        await directory(() =>
          clearThread(prisma, { ...owner, threadId: bot.threadId, botId: bot.id }),
        );
        await sync();
        await expect(queuedChatPurges()).resolves.toHaveLength(generation + 1);
      }

      await setConnectionStatus("active");
      expect(JSON.stringify(await noraHasInvoice())).toContain("Cedro sent the Acero invoice");
      vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", undefined);
      try {
        await expect(
          directory(
            () => prisma.$queryRaw`
            SELECT 1 FROM graphile_worker.jobs WHERE key = ${`org-memory-sync:${org}`}
          `,
          ),
        ).resolves.toHaveLength(1);
        await expect(syncOrganizationMemory(deps, org)).rejects.toThrow();
        await expect(provider.recall(search, agent)).resolves.toMatchObject({ ok: false });
        await expect(queuedChatPurges()).resolves.toHaveLength(2);
      } finally {
        vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", arkbrainOrigin);
      }
      await setConnectionStatus("migrating_back");
      const recovery = new PostgresRealtimeFanout({
        connectionString: process.env.DATABASE_URL!,
        publisher: db.pool,
      });
      try {
        await startOrganizationMemorySync(deps, recovery);
        await setConnectionStatus("active");
        await expect.poll(queuedChatPurges, { timeout: 10_000 }).toEqual([]);
      } finally {
        await recovery.close();
      }
      await expect
        .poll(() =>
          directory(
            () => prisma.$queryRaw`
        SELECT 1 FROM leases WHERE key = ${`org-memory-sync:${org}`}
      `,
          ),
        )
        .toEqual([]);

      expect(JSON.stringify(await noraHasInvoice())).not.toContain("Cedro sent the Acero invoice");

      await notes.commit(
        {
          ...index,
          content: stampMemoryEntry("Archive the old Acero checklist.", "2026-12-01", "2026-12-02"),
        },
        agent,
      );
      const current = await loadAgentMemory(notes, bot.id, agent, { today: "2026-12-03" });
      expect(current.documents.map((doc) => doc.content).join("\n")).not.toContain(
        "old Acero checklist",
      );
      expect(
        (await notes.read({ ...index, path: "ARCHIVE.md" }, agent)).documents[0]?.content,
      ).toContain("old Acero checklist");
      const draft = await notes.propose(bot.id, "Use PDF for Acero invoices.", {
        ...agent,
        privateMemberUserId: ada,
      });
      await documents(
        ownerContext,
        async (store) => {
          const review = (await listSecondfireEntries(store, office)).find(
            ({ id }) => id === draft.id,
          );
          expect(review).toMatchObject({ state: "review", body: "Use PDF for Acero invoices." });
          await store.write(
            `${draft.id}/revisions/${review!.revision}/approve`,
            { expected_revision: review!.revision },
            "POST",
          );
        },
        true,
      );
      expect(
        (await notes.read({ scope: "bot", botId: bot.id }, context)).documents.map(
          ({ content }) => content,
        ),
      ).toContain("Use PDF for Acero invoices.");
      const rule = await documents(ownerContext, (store) =>
        createSecondfireEntry(store, office, {
          kind: "rule",
          title: "PDF invoices",
          body: "Send Acero invoices in PDF.",
        }),
      );
      await expect(
        documents(
          context,
          (store) =>
            store.write(rule!.value.id, {
              body: "Send Acero invoices in Word.",
              expected_revision: rule!.value.revision,
            }),
          true,
        ),
      ).rejects.toMatchObject({ kind: "FORBIDDEN" });
      const sheet = {
        kind: "sheet" as const,
        title: "Acero invoice sheet",
        body: "A PDF template for Acero.",
      };
      const savedSheet = await documents(
        context,
        (store) => createSecondfireEntry(store, office, sheet, "writer-test"),
        true,
      );
      await expect(
        documents(
          context,
          (store) => createSecondfireEntry(store, office, sheet, "writer-test"),
          true,
        ),
      ).resolves.toEqual(savedSheet);
      await expect(
        documents(
          context,
          (store) =>
            createSecondfireEntry(
              store,
              office,
              { ...sheet, body: "A different template." },
              "writer-test",
            ),
          true,
        ),
      ).rejects.toMatchObject({ kind: "CONFLICT" });
      await documents(
        context,
        (store) =>
          createSecondfireEntry(store, office, {
            kind: "rule",
            title: "Ada's format",
            body: "Use Word for Ada.",
            exceptionOf: rule!.value.id,
          }),
        true,
      );

      await documents(
        context,
        async (store) => {
          const [sheet] = await store.history(savedSheet!.value.id);
          const changed = await store.write(sheet!.id, {
            body: "Second Acero template.",
            title: sheet!.title,
            labels: sheet!.labels,
            metadata: sheet!.metadata,
            expected_revision: sheet!.revision,
          });
          expect((await store.history(sheet!.id)).map(({ revision }) => revision)).toEqual([2, 1]);
          await store.write(
            `${sheet!.id}/restore`,
            { revision: sheet!.revision, expected_revision: changed.revision },
            "POST",
          );
          expect((await store.get(sheet!.id))?.body).toBe("A PDF template for Acero.");
        },
        true,
      );
      await documents(
        ownerContext,
        async (store) => {
          for (const [title, body] of [
            ["Acero locker", "Password: invented-secret-839105"],
            ["Acero cabinet", "Password: invented-secret-639104"],
          ] as const) {
            await expect(
              createSecondfireEntry(store, office, { kind: "sheet", title, body }),
            ).resolves.toMatchObject({ masked: true });
          }
          await expect(reviewDuplicates(store, office)).resolves.toEqual({ review: 1 });
        },
        true,
      );
      await expect(
        documents(
          ownerContext,
          (store) =>
            store.write("", {
              scope_id: store.personScope,
              path: "review.md",
              title: "Test",
              body: "Memory",
              audience: "person",
              state: "review",
            }),
          true,
        ),
      ).rejects.toMatchObject({
        kind: "UNPROCESSABLE_CONTENT",
        code: "MEMORY_REVIEW_REQUIRES_GROUP",
      });

      const restricted = await documents(ownerContext, (store) =>
        store.write("", {
          scope_id: store.groupScope,
          space_id: store.remoteSpaceId,
          audience: "team",
          labels: ["koala-sheet"],
          metadata: { spaceId: office },
          sensitivity: 3,
          title: "Restricted Acero billing",
          path: "acero-billing.md",
          body: "Acero restricted billing.",
        }),
      );
      await expect(documents(agent, (store) => store.get(restricted!.value.id))).resolves.toEqual({
        value: undefined,
      });
      for (const modelLocation of ["local", "enclave"] as const) {
        await expect(
          documents({ ...agent, modelLocation }, (store) =>
            store.search("Acero billing", "koala-sheet"),
          ),
        ).resolves.toMatchObject({
          value: expect.arrayContaining([
            expect.objectContaining({ id: restricted!.value.id, sensitivity: 3 }),
          ]),
        });
      }
      await expect(
        runAsTenant(member, () => pilotRunHasRestrictedData(prisma, { threadId: run.threadId })),
      ).resolves.toBe(true);
      await expect(
        assertPilotThreadExportAllowed(prisma, member, run.threadId),
      ).rejects.toMatchObject({ kind: "FORBIDDEN" });
      const sampleReply = "Invented Acero detail from a later turn.";
      const laterRun = await directory(async () => {
        await prisma.bot.update({ where: { id: bot.id }, data: { notifyOnFinish: true } });
        const later = await prisma.run.create({
          data: { ...now, taskId: run.taskId, trigger: "user", status: "completed" },
        });
        await prisma.message.create({
          data: {
            threadId: run.threadId,
            seq: 1,
            role: "bot",
            botId: bot.id,
            runId: later.id,
            blocks: [{ kind: "text", text: sampleReply }],
          },
        });
        return later;
      });
      const adaActor = { ...member, email: `${ada}@example.test`, isDeploymentOwner: false };
      const roster = await runAsTenant(member, () => createRepos(prisma).listBots(adaActor));
      expect(roster.find(({ id }) => id === bot.id)).toMatchObject({ preview: "" });
      const publishChatAlert = vi.fn(
        async (_userId: string, _alert: { body: string }) => undefined,
      );
      const send = vi.fn(
        async (_notice: { body: string }, _context: { userId: string }) => undefined,
      );
      await runAsTenant(member, () =>
        notifyRun(
          {
            prisma,
            events: { publishChatAlert },
            notifications: { send },
          } as unknown as ExecutorDeps,
          laterRun,
          {
            kind: "completion",
            title: "Cedro finished",
            body: sampleReply,
            botId: bot.id,
            runId: laterRun.id,
            threadId: laterRun.threadId,
          },
        ),
      );
      const genericBody = "Open the chat to see the update.";
      expect(publishChatAlert.mock.calls.map(([id]) => id)).toEqual(
        expect.arrayContaining([nora, ada]),
      );
      expect(send.mock.calls.map(([, { userId }]) => userId)).toEqual(
        expect.arrayContaining([nora, ada]),
      );
      for (const [, alert] of publishChatAlert.mock.calls) expect(alert.body).toBe(genericBody);
      for (const [notice] of send.mock.calls) expect(notice.body).toBe(genericBody);
      let reachedModel = false;
      const runtime: AgentRuntime = {
        describe: () => ({
          id: "stub",
          contractVersion: "1",
          adapterVersion: "1",
          capabilities: { streaming: true, compaction: true, tools: true, scripted: true },
        }),
        abort: async () => {},
        async *run() {
          reachedModel = true;
          yield { type: "text" as const, text: "Ready." };
        },
      };
      const guarded = pilotRuntimeWithPermissions(prisma, runtime, undefined, {
        documents,
        permitRestrictedModel: async (_person, model, turnLocation) =>
          turnLocation === "enclave" && model.connectionId === "organization:cedro-test-enclave",
      });
      const request: AgentRunRequest = {
        botId: bot.id,
        threadId: run.threadId,
        runId: run.id,
        prompt: "Next Studio Acero turn",
        instructions: "",
        history: [],
        tools: [],
        model: { provider: "openai", id: "cedro" },
      };
      await expect(
        guarded.run(request, agent)[Symbol.asyncIterator]().next(),
      ).rejects.toMatchObject({ kind: "FORBIDDEN" });
      expect(reachedModel).toBe(false);
      await expect(
        guarded
          .run(
            {
              ...request,
              model: { ...request.model, connectionId: "organization:cedro-test-enclave" },
            },
            { ...agent, modelLocation: "enclave" },
          )
          [Symbol.asyncIterator]()
          .next(),
      ).resolves.toMatchObject({ value: { type: "text", text: "Ready." } });
      expect(reachedModel).toBe(true);
      const unavailableFetch = globalThis.fetch;
      vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 429 })));
      try {
        await expect(loadAgentMemory(notes, bot.id, agent)).resolves.toMatchObject({
          unavailable: true,
          documents: [],
        });
      } finally {
        vi.stubGlobal("fetch", unavailableFetch);
      }

      // Rollback leaves both the previous access decision and job schedule intact.
      await expect(
        directory(() =>
          prisma.$transaction(async (tx) => {
            await tx.spaceMember.delete({ where: { spaceId_userId: member } });
            await expect(
              tx.$queryRaw`SELECT 1 FROM graphile_worker.jobs WHERE key = ${`org-memory-sync:${org}`}`,
            ).resolves.toHaveLength(1);
            throw new Error("rollback");
          }),
        ),
      ).rejects.toThrow("rollback");
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: true });

      const realFetch = globalThis.fetch;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await realFetch(input, init);
        if (String(input).endsWith("/v1/search")) {
          // Commit a change in the other space before Koala rechecks the search it just sent.
          await runAsTenant(
            owner,
            () => prisma.$executeRaw`
            INSERT INTO secondfire_model_level_blocks (space_id, level) VALUES (${office}, 'privato')
          `,
          );
        }
        return response;
      });
      try {
        await expect(deskProvider.recall(search, guestContext)).resolves.toMatchObject({
          ok: true,
        });
      } finally {
        vi.unstubAllGlobals();
      }
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
      await expect(deskProvider.recall(search, guestContext)).resolves.toMatchObject({ ok: true });
      // Arkbrain is real. Only the next PATCH response is simulated to exercise rate limiting.
      let patches = 0;
      vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method !== "PATCH") return realFetch(input, init);
        if (++patches === 1)
          return Promise.resolve(
            new Response(null, {
              status: 429,
              headers: { "Retry-After": "45" },
            }),
          );
        return realFetch(input, init);
      });
      try {
        await sync();
        await sync();
        expect(patches).toBe(1);
        await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
        const [backoff] = await directory(
          () => prisma.$queryRaw<{ delayed: boolean }[]>`
            SELECT j.run_at = c.retry_after AND j.run_at > now() + interval '40 seconds' AS delayed
            FROM graphile_worker.jobs j JOIN secondfire_organization_memory_connections c
              ON j.key = 'org-memory-sync:' || c.organization_id
            WHERE c.organization_id = ${org}
          `,
        );
        expect(backoff?.delayed).toBe(true);
        await directory(
          () => prisma.$executeRaw`
          UPDATE secondfire_organization_memory_connections SET retry_after = now() WHERE organization_id = ${org}
        `,
        );
        await sync();
        expect(patches).toBe(9);
        // A second level block does not change the grant ceiling once the first exists.
        await runAsTenant(
          owner,
          () => prisma.$executeRaw`
          INSERT INTO secondfire_model_level_blocks (space_id, level) VALUES (${office}, 'riservato')
        `,
        );
        await sync();
        expect(patches).toBe(9);
      } finally {
        vi.unstubAllGlobals();
      }
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: true });

      await directory(() =>
        prisma.space.update({ where: { id: office }, data: { pausedAt: new Date() } }),
      );
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
      await sync();
      await directory(() =>
        prisma.space.update({ where: { id: office }, data: { pausedAt: null } }),
      );
      await sync();
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: true });
      expect(await agentLinks()).toEqual(originalAgents);

      await directory(() =>
        prisma.user.update({ where: { id: ada }, data: { deactivatedAt: new Date() } }),
      );
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
      await expect(provider.recall(search, { ...context, userId: nora })).resolves.toMatchObject({
        ok: true,
      });
      await sync();
      await directory(() =>
        prisma.user.update({ where: { id: ada }, data: { deactivatedAt: null } }),
      );
      await sync();
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: true });

      expect(await agentLinks()).toEqual(originalAgents);
      vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", undefined);
      await runAsTenant(
        owner,
        () => prisma.$executeRaw`
        INSERT INTO secondfire_model_level_blocks (space_id, level) VALUES (${office}, 'pubblico')
      `,
      );
      await expect(syncOrganizationMemory(deps, org)).rejects.toThrow();
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
      vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", arkbrainOrigin);
      await startOrganizationMemorySync(deps, realtime);
      await expect
        .poll(
          () =>
            directory(
              () => prisma.$queryRaw`
          SELECT 1 FROM secondfire_organization_memory_connections
          WHERE organization_id = ${org} AND revision = synced_revision
        `,
            ),
          { timeout: 10_000 },
        )
        .toHaveLength(1);
      await expect(
        provider.recall(search, { ...context, modelLocation: "local" }),
      ).resolves.toMatchObject({ ok: true });
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
      await runAsTenant(
        owner,
        () => prisma.$executeRaw`
        DELETE FROM secondfire_model_level_blocks WHERE space_id = ${office} AND level = 'pubblico'
      `,
      );
      await expect
        .poll(() => provider.recall(search, context), { timeout: 10_000 })
        .toMatchObject({ ok: true });
      await realtime.close();
      await expect
        .poll(() =>
          directory(
            () => prisma.$queryRaw`
        SELECT 1 FROM leases WHERE key = ${`org-memory-sync:${org}`}
      `,
          ),
        )
        .toEqual([]);

      const annex = await directory(() =>
        prisma.$transaction((tx) =>
          createOwnSpace(tx, { organizationId: org, userId: ada, name: "Sportello Acero" }),
        ),
      );
      await sync();
      const annexContext = { ...agent, spaceId: annex };
      const [starter] = (await notes.read({ scope: "user", path: "MEMORY.md" }, annexContext))
        .documents;
      expect(starter?.revision).toBe(1);
      await expect(
        directory(() => prisma.memoryDocument.count({ where: { spaceId: annex } })),
      ).resolves.toBe(0);
      await sync();
      expect(
        (await notes.read({ scope: "user", path: "MEMORY.md" }, annexContext)).documents[0]?.id,
      ).toBe(starter?.id);

      const privateEvent = async (label: string, ctx: AdapterContext) => {
        await expect(
          provider.retainConversation!(
            {
              ...event,
              runId: randomUUID(),
              turns: [{ ...event.turns[0]!, content: label }],
            },
            { ...ctx, privateMemberUserId: ada },
          ),
        ).resolves.toMatchObject({ ok: true });
      };
      const privateInOffice = {
        ...agent,
        privateMemberUserId: ada,
        modelLocation: "local" as const,
      };
      const privateInAnnex = { ...annexContext, privateMemberUserId: ada };
      await privateEvent("Ada assembled the Office binder.", agent);
      await privateEvent("Ada archived the Sportello binder.", annexContext);
      const findBinder = async (label: string, ctx = privateInAnnex) => {
        const found = await provider.recall({ ...search, query: label }, ctx);
        if (!found.ok) throw new Error("Could not read the Studio Acero event");
        const hit = found.value.find(({ memory }) => memory.includes(label));
        if (!hit) throw new Error("Missing Studio Acero event");
        return hit.id;
      };
      const officeEventId = await findBinder("Ada assembled the Office binder", privateInOffice);
      const deskEventId = await findBinder("Ada archived the Sportello binder");
      await withArkbrainAccess(
        prisma,
        secrets,
        connection,
        privateInAnnex,
        "human",
        async (access, client) => {
          await expect(
            client(
              "GET",
              `/v1/events/${deskEventId}`,
              z.object({
                audience: z.string(),
                group_id: z.uuid().nullable(),
                scope_id: z.uuid(),
                space_id: z.uuid(),
              }),
            ),
          ).resolves.toEqual({
            audience: "person",
            group_id: null,
            scope_id: access.group_scope,
            space_id: access.remote_space_id,
          });
          await expect(client("GET", "/v1/admin/tenant", z.unknown())).rejects.toMatchObject({
            status: 403,
          });
          await expect(
            client("POST", "/v1/admin/imports/rollback", z.unknown(), {
              import_keys: ["invented"],
            }),
          ).rejects.toMatchObject({ status: 403 });
        },
      );
      const legacyEvent = await withArkbrainAccess(
        prisma,
        secrets,
        connection,
        privateInAnnex,
        "human",
        (access, client) =>
          client("POST", "/v1/events", z.object({ id: z.uuid() }), {
            text: "An older Sportello reminder.",
            source: bot.id,
            channel_id: access.channel_id,
            scope_id: access.person_scope,
            audience: "person",
            metadata: { spaceId: annex },
          }),
      );
      await expect(findBinder("An older Sportello reminder.")).resolves.toBe(legacyEvent.id);
      const privateNote = await notes.commit(
        {
          scope: "member",
          botId: bot.id,
          path: "marked-private.md",
          content: "A private reminder.",
        },
        privateInAnnex,
      );
      await notes.commit(
        {
          scope: "member",
          botId: bot.id,
          path: "marked-private.md",
          content: "A revised private reminder.",
        },
        privateInAnnex,
      );
      await withArkbrainAccess(
        prisma,
        secrets,
        connection,
        privateInAnnex,
        "human",
        async (_, client) => {
          const receipt = z.object({
            metadata: z.record(z.string(), z.unknown()),
            revision: z.number(),
          });
          await expect(
            client("GET", `/v1/documents/${privateNote.id}`, receipt),
          ).resolves.toMatchObject({
            metadata: { koala_space_id: annex, koala_visibility: "private" },
            revision: 2,
          });
        },
      );
      const document = await withArkbrainAccess(
        prisma,
        secrets,
        connection,
        privateInAnnex,
        "human",
        async (access, client) => {
          const created = await client("PUT", "/v1/documents", z.object({ id: z.uuid() }), {
            scope_id: access.person_scope,
            audience: "person",
            path: "personal.md",
            title: "Sportello binder",
            body: "Ada's private binder.",
            metadata: { spaceId: annex },
          });
          await client("PUT", `/v1/documents/${created.id}`, z.object({}), {
            body: "Ada's updated private binder.",
            expected_revision: 1,
            metadata: { spaceId: annex },
          });
          return created;
        },
      );
      await documents(
        privateInAnnex,
        async (store) => {
          const created = await store.write("", {
            scope_id: store.personScope,
            audience: "person",
            path: "restore-private.md",
            title: "Private history",
            body: "First reminder.",
            metadata: { spaceId: annex },
          });
          const edited = await store.write(created.id, {
            expected_revision: created.revision,
            body: "Second reminder.",
            metadata: { spaceId: annex },
          });
          await store.write(
            `${created.id}/restore`,
            {
              expected_revision: edited.revision,
              revision: created.revision,
            },
            "POST",
          );
          await expect(store.get(created.id)).resolves.toMatchObject({
            metadata: { koala_space_id: annex, koala_visibility: "private" },
            body: "First reminder.",
          });
        },
        true,
      );
      const readPersonKey = async () => {
        const [person] = await directory(
          () => prisma.$queryRaw<{ secret_id: string | null }[]>`
          SELECT secret_id FROM secondfire_organization_memory_links
          WHERE organization_id = ${org} AND user_id = ${ada} AND kind = 'person'
        `,
        );
        return person?.secret_id;
      };
      const setPersonKey = (id: string | null) =>
        directory(
          () => prisma.$executeRaw`
          UPDATE secondfire_organization_memory_links SET secret_id = ${id}
          WHERE organization_id = ${org} AND user_id = ${ada} AND kind = 'person'
        `,
        );
      const leaveAnnex = () =>
        directory(() =>
          prisma.spaceMember.delete({ where: { spaceId_userId: { spaceId: annex, userId: ada } } }),
        );
      const oldSecretId = await readPersonKey();
      expect(oldSecretId).toBeTruthy();
      await setPersonKey(null);
      await expect(notes.read({ scope: "user" }, context)).rejects.toMatchObject({
        kind: "UNPROCESSABLE_CONTENT",
        code: "MEMORY_PERSON_KEY_REQUIRED",
      });
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
      const departedMembership = await leaveAnnex();
      const syncs = await Promise.allSettled([
        syncOrganizationMemory(deps, org),
        syncOrganizationMemory(deps, org),
      ]);
      for (const result of syncs)
        if (result.status === "rejected" && !(result.reason instanceof LeaseHeldError))
          throw result.reason;
      const secretId = await readPersonKey();
      expect(secretId).toBeTruthy();
      expect(secretId).not.toBe(oldSecretId);
      const oldKey = await directory(() =>
        loadMemoryCredential(prisma, secrets, org, oldSecretId!),
      );
      expect(
        (await fetch(`${url}/v1/documents`, { headers: { authorization: `Bearer ${oldKey}` } }))
          .status,
      ).toBe(401);
      await withArkbrainAccess(
        prisma,
        secrets,
        connection,
        privateInOffice,
        "human",
        async (_access, client) => {
          await expect(
            client("GET", `/v1/documents/${document.id}`, z.object({ state: z.string() })),
          ).rejects.toMatchObject({ status: 404 });
          await expect(
            client("GET", `/v1/documents/${privateNote.id}`, z.unknown()),
          ).rejects.toMatchObject({ status: 404 });
          await expect(
            client("GET", `/v1/events/${deskEventId}`, z.unknown()),
          ).rejects.toMatchObject({
            status: 404,
          });
          await expect(
            client("GET", `/v1/events/${legacyEvent.id}`, z.unknown()),
          ).rejects.toMatchObject({ status: 404 });
          await expect(
            client("GET", `/v1/events/${officeEventId}`, z.unknown()),
          ).resolves.toBeTruthy();
        },
      );
      await expect(provider.recall(search, privateInAnnex)).resolves.toMatchObject({ ok: false });
      await sync();
      expect(await readPersonKey()).toBe(secretId);

      await directory(() => prisma.spaceMember.create({ data: departedMembership }));
      await sync();
      await privateEvent("Ada labeled the Sportello shelf.", annexContext);
      const shelfEventId = await findBinder("Ada labeled the Sportello shelf");
      const pendingMembership = () =>
        directory(
          () => prisma.$queryRaw`
          SELECT 1 FROM secondfire_organization_memory_links WHERE organization_id = ${org}
            AND space_id = ${annex} AND user_id = ${ada} AND kind = 'membership'
        `,
        );
      const annexDirectory = await withArkbrainAccess(
        prisma,
        secrets,
        connection,
        privateInAnnex,
        "human",
        async (access) => access,
      );
      const batchDsn =
        process.env.SECONDFIRE_TEST_ARKBRAIN_OWNER_DSN ?? process.env.KOALA_TEST_ARKBRAIN_OWNER_DSN;
      if (batchDsn) {
        await withArkbrainAccess(
          prisma,
          secrets,
          connection,
          privateInAnnex,
          "human",
          async (access, client) => {
            const marker = randomUUID();
            for (let index = 0; index < 5; index++) {
              await client("POST", "/v1/events", z.object({ id: z.uuid() }), {
                text: `An invented batch note ${index}`,
                source: "studio-fixture",
                channel_id: access.channel_id,
                scope_id: access.group_scope,
                space_id: access.remote_space_id,
                audience: "person",
                metadata: { koalaPurgeFixture: marker },
              });
            }
            await assertStudioAceroBatches(
              batchDsn,
              connection.tenant_id,
              access.group_scope,
              client,
              marker,
            );
          },
        );
      }
      const adminKey = await directory(() =>
        loadMemoryCredential(prisma, secrets, org, connection.secret_id),
      );
      const exitAdmin = await arkbrainClient(connection, adminKey);
      await expect(
        exitAdmin(
          "DELETE",
          `/v1/admin/groups/${annexDirectory.group_id}/members/${annexDirectory.person_id}`,
          z.object({ deleted: z.literal(true) }),
        ),
      ).resolves.toEqual({ deleted: true });
      const externalAgent = (await agentLinks()).find(
        ({ space_id, user_id, kind }) =>
          space_id === annex && user_id === ada && kind === "private:external",
      );
      const externalKey = await directory(() =>
        loadMemoryCredential(prisma, secrets, org, externalAgent!.secret_id),
      );
      const external = await arkbrainClient(connection, externalKey);
      await expect(
        external("POST", "/v1/events/purge", z.unknown(), {
          scope_id: annexDirectory.group_scope,
          source: "studio-fixture",
          dry_run: true,
        }),
      ).rejects.toMatchObject({ status: 403, code: "forbidden" });

      await leaveAnnex();
      // A previous worker could finish its human purge before crashing.
      await directory(
        () => prisma.$executeRaw`
        UPDATE secondfire_organization_memory_links SET applied_state = '{"exiting":true,"purged":true}'::jsonb
        WHERE organization_id = ${org} AND space_id = ${annex} AND user_id = ${ada} AND kind = 'membership'
      `,
      );
      const fetchLive = globalThis.fetch;
      const expireDelay = () =>
        directory(
          () => prisma.$executeRaw`
        UPDATE secondfire_organization_memory_connections SET retry_after = now() WHERE organization_id = ${org}
      `,
        );
      const purgeModes: boolean[] = [];
      const mismatched = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        if (String(input).endsWith("/v1/documents/purge")) {
          const { dry_run } = JSON.parse(String(init?.body)) as { dry_run: boolean };
          purgeModes.push(dry_run);
          return Response.json({
            dry_run,
            documents_purged: dry_run ? 1 : 0,
            revisions_purged: dry_run ? 1 : 0,
          });
        }
        return fetchLive(input, init);
      });
      try {
        await sync();
        expect(purgeModes).toEqual([true, false]);
        await expect(pendingMembership()).resolves.toHaveLength(1);
      } finally {
        mismatched.mockRestore();
      }
      await expireDelay();
      const fetchArkbrain = globalThis.fetch;
      const interrupted = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        if (String(input).endsWith("/v1/documents/purge"))
          return new Response(JSON.stringify({ code: "unavailable" }), { status: 503 });
        return fetchArkbrain(input, init);
      });
      try {
        await expect(syncOrganizationMemory(deps, org)).rejects.toBeInstanceOf(
          ArkbrainRequestError,
        );
        await expect(pendingMembership()).resolves.toHaveLength(1);
      } finally {
        interrupted.mockRestore();
      }
      await sync();
      await expect(pendingMembership()).resolves.toEqual([]);
      await withArkbrainAccess(
        prisma,
        secrets,
        connection,
        privateInOffice,
        "human",
        async (_access, client) => {
          await expect(
            client("GET", `/v1/events/${shelfEventId}`, z.unknown()),
          ).rejects.toMatchObject({
            status: 404,
          });
        },
      );
      vi.stubGlobal("fetch", () =>
        Promise.resolve(
          Response.json(
            {
              code: "group_is_write_boundary",
              detail: "The group controls writes to a tenant scope",
            },
            { status: 409 },
          ),
        ),
      );
      try {
        await expect(deleteArkbrainSpace(deps, annex, agent.signal)).rejects.toMatchObject({
          code: "MEMORY_GROUP_WRITE_BOUNDARY",
        });
        await expect(directory(() => prisma.space.count({ where: { id: annex } }))).resolves.toBe(
          1,
        );
      } finally {
        vi.unstubAllGlobals();
      }
      await expect(deleteArkbrainSpace(deps, annex, agent.signal)).resolves.toBe(true);
      await expect(deleteArkbrainSpace(deps, annex, agent.signal)).resolves.toBe(true);
      await directory(() => prisma.space.delete({ where: { id: annex } }));
      await sync();

      const sharedBeforeLeaving = {
        ...event,
        runId: randomUUID(),
        turns: [{ ...event.turns[0]!, content: "Ada follows the Acero invoice." }],
      };
      await expect(provider.retainConversation!(sharedBeforeLeaving, agent)).resolves.toMatchObject(
        { ok: true },
      );
      await directory(() =>
        prisma.member.deleteMany({ where: { userId: ada, organizationId: org } }),
      );
      await sync();
      await expect(provider.recall(search, privateInOffice)).resolves.toMatchObject({ ok: false });
      expect(
        JSON.stringify(
          await provider.recall(
            { ...search, query: "Ada follows the Acero invoice." },
            { ...ownerContext, modelLocation: "local" },
          ),
        ),
      ).toContain("Ada follows the Acero invoice");
      await documents(
        ownerContext,
        async (store) => {
          const shared = await store.get(savedSheet!.value.id);
          expect(shared?.author_id).toBeNull();
        },
        true,
      );

      const ownerLocal = { ...ownerContext, modelLocation: "local" as const };
      const botToRemove = await runAsTenant(owner, () =>
        createRepos(prisma).createBot(
          { ...owner, email: "nora@example.test", isDeploymentOwner: false },
          { name: "Abete", description: "", instructions: "", notifyOnFinish: false },
        ),
      );
      await sync();
      const botHistory = {
        ...event,
        botId: botToRemove.id,
        threadId: botToRemove.threadId,
        runId: randomUUID(),
        turns: [{ ...event.turns[0]!, content: "Abete prepared the meeting room." }],
      };
      await expect(provider.retainConversation!(botHistory, ownerLocal)).resolves.toMatchObject({
        ok: true,
      });
      const recallBot = () =>
        provider.recall(
          {
            ...search,
            botId: botToRemove.id,
            scope: "isolated",
            query: "Abete prepared the meeting room.",
          },
          ownerLocal,
        );
      expect(JSON.stringify(await recallBot())).toContain("Abete prepared the meeting room");
      await directory(() => prisma.bot.delete({ where: { id: botToRemove.id } }));
      await sync();
      expect(JSON.stringify(await recallBot())).not.toContain("Abete prepared the meeting room");

      await eraseArkbrainAccount(deps, ivo, agent.signal);
      await expect(deskProvider.recall(search, guestContext)).resolves.toEqual({
        ok: true,
        value: [],
      });
      // The account deletion then removes Ivo, and the sync drops his link.
      await directory(() => prisma.user.delete({ where: { id: ivo } }));
      await sync();

      await changeOrganizationMemory(deps, owner, { action: "rotate" });
      const old = await fetch(`${url}/v1/admin/tenant`, {
        headers: { authorization: `Bearer ${key}` },
      });
      expect(old.status).toBe(401);
      expect((await resolve.resolve(office))?.provider.connectionIdentity).toBe(
        provider.connectionIdentity,
      );
      const tenantLinks = await runAsTenant(
        owner,
        () => prisma.$queryRaw`SELECT * FROM secondfire_organization_memory_links`,
      );
      expect(tenantLinks).toEqual([]);
      await expect(organizationMemorySettings(deps, owner)).resolves.toMatchObject({
        enabled: true,
      });
      await changeOrganizationMemory(deps, owner, { action: "return" });
      await sync();
      await expect(organizationMemorySettings(deps, owner)).resolves.toMatchObject({
        status: "off",
        migration: { direction: "to_base", phase: "done", reason: null, review: [] },
      });
      expect(await resolve.resolve(office)).toBeNull();
    } finally {
      await realtime.close();
      await directory(async () => {
        await prisma.organization.deleteMany({ where: { id: org } });
        await prisma.user.deleteMany({ where: { id: { in: [nora, ada, ivo] } } });
      });
      await prisma.$disconnect();
      await db.pool.end();
      vi.unstubAllEnvs();
    }
  },
  180_000,
);
