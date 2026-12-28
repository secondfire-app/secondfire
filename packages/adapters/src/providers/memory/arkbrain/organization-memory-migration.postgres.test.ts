import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { MemoryStore } from "@secondfire/adapter-kit";
import { createDb, createOwnSpace, createRepos, runAsSystem, runAsTenant } from "@secondfire/db";
import { writePilotEntries } from "@secondfire/secondfire/memory/base-entries-transfer";
import { expect, it, vi } from "vitest";
import * as z from "zod";
import { RoutingMemoryStore } from "../../../memory/routing-memory-store.js";
import { EncryptedSecretStore } from "../../../secrets/secrets.js";
import { arkbrainClient } from "./arkbrain-client.js";
import { memoryWriteKey } from "./arkbrain-documents.js";
import type { ImportItem } from "./arkbrain-import-plan.js";
import { importLimits, planImportBatches } from "./arkbrain-import-plan.js";
import { ArkbrainMemoryStore } from "./arkbrain-memory-store.js";
import { readMemoryDirectory, readMemoryMigration } from "./arkbrain-memory-transition.js";
import { organizationDocuments } from "./arkbrain-workspace-documents.js";
import { assertBaseMemoryImport } from "./base-memory-imports.js";
import { countBaseMemory, emptyBaseCounts } from "./base-memory-snapshot.js";
import { spaceMemoryConnection } from "./organization-memory.js";
import {
  changeOrganizationMemory,
  organizationMemorySettings,
} from "./organization-memory-settings.js";
import { syncOrganizationMemory } from "./organization-memory-sync.js";

const url = process.env.SECONDFIRE_TEST_ARKBRAIN_URL ?? process.env.KOALA_TEST_ARKBRAIN_URL;
const keyFile =
  process.env.SECONDFIRE_TEST_ARKBRAIN_KEY_FILE ?? process.env.KOALA_TEST_ARKBRAIN_KEY_FILE;
// A second, empty tenant of the same Arkbrain.
const secondKeyFile =
  process.env.SECONDFIRE_TEST_ARKBRAIN_SECOND_KEY_FILE ??
  process.env.KOALA_TEST_ARKBRAIN_SECOND_KEY_FILE;
const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const enabled =
  process.env.VERIFY_DATABASE === "1" &&
  (process.env.SECONDFIRE_PILOT_VERIFY ?? process.env.KOALA_PILOT_VERIFY) === "1";

it.skipIf(!enabled || !url || !keyFile || !secondKeyFile || !migrationUrl)(
  "moves Studio Acero memory to Arkbrain, back to Base, and restores it after a cold disconnection",
  async () => {
    const db = createDb(process.env.DATABASE_URL!);
    const schemaOwner = createDb(migrationUrl!);
    const prisma = db.prisma;
    const secrets = new EncryptedSecretStore(randomUUID());
    const deps = { prisma, secrets };
    const org = randomUUID();
    const office = randomUUID();
    const desk = randomUUID();
    const nora = randomUUID();
    const ada = randomUUID();
    const ivo = randomUUID();
    const owner = { spaceId: office, userId: nora };
    const key = (await readFile(keyFile!, "utf8")).trim();
    const secondKey = (await readFile(secondKeyFile!, "utf8")).trim();
    const context = (userId: string, spaceId: string = office) => ({
      spaceId,
      userId,
      signal: new AbortController().signal,
      operationId: "acero",
      traceId: "acero",
    });
    vi.stubEnv("KOALA_PILOT", "1");
    vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", new URL(url!).origin);
    const system = <T>(work: () => Promise<T>) => runAsSystem("Studio Acero fixture", work);
    const base = () => system(() => countBaseMemory(prisma, org));
    const settings = () => organizationMemorySettings(deps, owner);
    const officeExport = async () => {
      const [group] = await system(
        () => prisma.$queryRaw<{ remote_id: string }[]>`
          SELECT remote_id::text FROM secondfire_organization_memory_links
          WHERE organization_id = ${org} AND space_id = ${office} AND kind = 'group'
        `,
      );
      const response = await fetch(`${url}/v1/admin/groups/${group!.remote_id}/export`, {
        headers: { authorization: `Bearer ${key}` },
      });
      expect(response.status).toBe(200);
      return ((await response.json()) as { data: { documents: { id: string }[] } }).data;
    };
    const linkedRecords = async () => {
      const links = await system(
        () => prisma.$queryRaw<{ kind: string; remote_id: string }[]>`
          SELECT kind, remote_id::text FROM secondfire_organization_memory_links
          WHERE organization_id = ${org} AND kind IN ('group', 'person') AND remote_id IS NOT NULL
          ORDER BY remote_id
        `,
      );
      const of = (kind: string) => links.filter((l) => l.kind === kind).map((l) => l.remote_id);
      return { groups: of("group"), people: of("person") };
    };
    // Every document and event Koala reaches in a tenant, read with the tenant's own key.
    const tenantContent = async (
      records: { groups: string[]; people: string[] },
      tenantKey: string,
    ) => {
      const documents = new Set<string>();
      let events = 0;
      for (const path of [
        ...records.groups.map((id) => `groups/${id}/export`),
        ...records.people.map((id) => `people/${id}/export?version=4`),
      ]) {
        const response = await fetch(`${url}/v1/admin/${path}`, {
          headers: { authorization: `Bearer ${tenantKey}` },
        });
        expect(response.status).toBe(200);
        const { data } = (await response.json()) as {
          data: { documents: { id: string }[]; events?: unknown[] };
        };
        for (const document of data.documents) documents.add(document.id);
        events += data.events?.length ?? 0;
      }
      return { documents: [...documents].sort(), events };
    };
    const failArchive = (on: boolean) =>
      schemaOwner.prisma.$executeRawUnsafe(
        on
          ? `ALTER TABLE secondfire_organization_memory_archives ADD CONSTRAINT secondfire_acero_archive_fails CHECK (organization_id <> '${org}') NOT VALID`
          : "ALTER TABLE secondfire_organization_memory_archives DROP CONSTRAINT IF EXISTS secondfire_acero_archive_fails",
      );
    try {
      await system(async () => {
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
        ] as const) {
          await prisma.user.create({ data: { id: userId, name, email: `${userId}@example.test` } });
          await prisma.member.create({
            data: { id: randomUUID(), userId, organizationId: org, role, createdAt: new Date() },
          });
        }
        for (const [spaceId, userId, role] of [
          [office, nora, "owner"],
          [office, ada, "member"],
          [desk, ivo, "guest"],
        ] as const)
          await prisma.spaceMember.upsert({
            where: { spaceId_userId: { spaceId, userId } },
            create: {
              id: randomUUID(),
              spaceId,
              userId,
              role,
              organizationId: org,
              createdAt: new Date(),
            },
            update: { role },
          });
      });
      const createBot = (name: string) =>
        runAsTenant(owner, () =>
          createRepos(prisma).createBot(
            { ...owner, email: "nora@example.test", isDeploymentOwner: false },
            { name, description: "", instructions: "", notifyOnFinish: false },
          ),
        );
      const bot = await createBot("Cedro");
      const day = (n: number) => new Date(Date.UTC(2026, 10, n)).toISOString();
      const ruleId = randomUUID();
      await system(() =>
        prisma.$transaction(async (tx) => {
          const clients = await tx.memoryDocument.create({
            data: {
              spaceId: office,
              userId: nora,
              botId: bot.id,
              scope: "bot",
              path: "clienti.md",
              content: "Il cliente Rossi paga a 30 giorni.",
              revision: 2,
              createdAt: new Date(day(1)),
              updatedAt: new Date(day(2)),
            },
          });
          await tx.memoryRevision.createMany({
            data: [
              {
                documentId: clients.id,
                revision: 1,
                content: "Il cliente Rossi paga a 60 giorni.",
                createdAt: new Date(day(1)),
              },
              {
                documentId: clients.id,
                revision: 2,
                content: "Il cliente Rossi paga a 30 giorni.",
                createdAt: new Date(day(2)),
              },
            ],
          });
          for (const [userId, path, content] of [
            [nora, "accessi.md", "Password del gestionale: sk-invented-secret-839105-acero"],
            [ada, "natura.md", "La quercia è lontana."],
          ] as const)
            await tx.memoryDocument.create({
              data: { spaceId: office, userId, scope: "user", path, content },
            });
          const preferences = await tx.memberMemoryDocument.create({
            data: {
              spaceId: office,
              botId: bot.id,
              memberUserId: ada,
              path: "preferenze.md",
              content: "Preferisco risposte brevi.",
            },
          });
          await tx.memberMemoryRevision.create({
            data: {
              documentId: preferences.id,
              revision: 1,
              content: "Preferisco risposte brevi.",
            },
          });
          await tx.memorySuggestion.createMany({
            data: [
              {
                spaceId: office,
                botId: bot.id,
                proposerUserId: ada,
                content: "Ricorda il listino 2027.",
              },
              {
                spaceId: office,
                botId: bot.id,
                proposerUserId: ada,
                content: "Le offerte valgono 30 giorni.",
                status: "approved",
                reviewerUserId: nora,
                reviewedAt: new Date(day(3)),
              },
            ],
          });
          const revision = (
            n: number,
            title: string,
            body: string,
            editorId: string,
            createdAt: string,
          ) => ({
            id: randomUUID(),
            revision: n,
            title,
            body,
            state: "active" as const,
            editorId,
            createdAt,
          });
          await writePilotEntries(prisma, tx, [
            {
              id: ruleId,
              spaceId: office,
              authorId: nora,
              kind: "rule",
              exceptionOf: null,
              revisions: [
                revision(1, "Fatture", "Le fatture partono in PDF.", nora, day(4)),
                revision(2, "Fatture", "Le fatture partono in PDF entro il 5.", nora, day(5)),
              ],
            },
            {
              id: randomUUID(),
              spaceId: office,
              authorId: ada,
              kind: "rule",
              exceptionOf: ruleId,
              revisions: [
                revision(1, "Fatture estere", "Ai clienti esteri in inglese.", ada, day(6)),
              ],
            },
          ]);
        }),
      );
      const original = await base();
      expect(original).toMatchObject({
        privateNotes: 1,
        suggestions: 2,
        entries: 2,
        entryRevisions: 3,
      });

      // Connecting starts the move: memory writes wait and Base rows cannot change.
      await changeOrganizationMemory(deps, owner, { action: "connect", baseUrl: url!, key });
      const admin = await arkbrainClient({ base_url: url!, settings: {} }, key);
      const retired = await admin(
        "POST",
        "/v1/admin/groups",
        z.object({
          id: z.uuid(),
          scope_id: z.uuid(),
          space_id: z.uuid(),
        }),
        { label: "Retired fixture directory" },
      );
      await system(
        () => prisma.$executeRaw`
        INSERT INTO secondfire_organization_memory_links
          (organization_id, space_id, kind, remote_id, scope_id, remote_space_id)
        VALUES (${org}, ${"retired-fixture-space"}, 'group',
          ${retired.id}::uuid, ${retired.scope_id}::uuid, ${retired.space_id}::uuid)
      `,
      );
      await expect(settings()).resolves.toMatchObject({
        status: "migrating",
        migration: { direction: "to_arkbrain", phase: "running" },
      });
      const baseStore = { commit: vi.fn() } as unknown as MemoryStore;
      await expect(
        new RoutingMemoryStore(baseStore, prisma, secrets).commit(
          { scope: "user", path: "MEMORY.md", content: "Scrittura concorrente" },
          context(ada),
        ),
      ).rejects.toMatchObject({ code: "MEMORY_TRANSFER_IN_PROGRESS" });
      expect(baseStore.commit).not.toHaveBeenCalled();
      await expect(
        system(() =>
          prisma.memoryDocument.create({
            data: { spaceId: office, userId: ada, scope: "user", path: "x.md", content: "x" },
          }),
        ),
      ).rejects.toThrow("Organization memory is kept in Arkbrain");
      await expect(assertBaseMemoryImport(prisma, office)).rejects.toMatchObject({
        code: "MEMORY_IMPORT_IN_ARKBRAIN",
      });

      // A refused document stops the move before active and is listed for the owner.
      await syncOrganizationMemory(deps, org);
      await expect(settings()).resolves.toMatchObject({
        status: "off",
        migration: {
          phase: "stopped",
          reason: "documents_refused",
          review: [
            { kind: "note", title: "natura.md", space: "Ufficio", code: "sensitivity_raised" },
          ],
        },
      });
      expect(await base()).toEqual(original);
      await expect(
        admin("GET", `/v1/admin/groups/${retired.id}/export`, z.object({})),
      ).resolves.toEqual({});
      const stopped = await system(() => readMemoryMigration(prisma, org));
      const refused = await system(() =>
        prisma.memoryDocument.findFirstOrThrow({
          where: { spaceId: office, path: "natura.md" },
        }),
      );
      const group = (await system(() => readMemoryDirectory(prisma, org))).groups.get(office)!;
      const importKey = memoryWriteKey(
        "koala-base-import",
        stopped!.migration_id,
        "memory_documents",
        refused.id,
      );
      const source = {
        kind: "note",
        id: refused.id,
        spaceId: office,
        title: "Test import",
      } as const;
      const item: ImportItem = {
        source,
        document: {
          import_key: importKey,
          scope_id: group.scope_id,
          group_id: group.remote_id,
          space_id: group.remote_space_id,
          author_id: null,
          audience: "team",
          state: "active",
          editable_by: "members",
          sensitivity: 1,
          sensitivity_ceiling: 1,
          path: "parts.md",
          title: "Parts",
          labels: [],
          metadata: {},
          revisions: ["First part", "Second part"].map((body) => ({
            body,
            person_id: null,
            created_at: "2026-11-01T00:00:00.000Z",
          })),
        },
      };
      const [first, last] = planImportBatches([item], {
        ...importLimits,
        revisions: 1,
      }).batches.flat();
      if (!first || !last) throw new Error("Missing multipart fixture");
      const part = (item: ImportItem, key = importKey) =>
        admin(
          "POST",
          "/v1/admin/import",
          z.object({ documents: z.array(z.object({ id: z.uuid() })).length(1) }),
          { documents: [{ ...item.document, import_key: key }] },
        );
      await expect(part(last)).rejects.toMatchObject({ status: 409, code: "import_out_of_order" });
      const multipart = memoryWriteKey("studio-test-multipart");
      const opened = await part(first, multipart);
      const closed = await part(last, multipart);
      expect(closed.documents[0]?.id).toBe(opened.documents[0]?.id);
      const rolledBack = z.object({
        documents_removed: z.number(),
        revisions_removed: z.number(),
        unknown: z.array(z.string()),
      });
      for (const dry_run of [true, false]) {
        await expect(
          admin("POST", "/v1/admin/imports/rollback", rolledBack, {
            import_keys: [multipart, "missing-test-fixture"],
            dry_run,
          }),
        ).resolves.toEqual({
          documents_removed: 1,
          revisions_removed: 2,
          unknown: ["missing-test-fixture"],
        });
      }
      await part(first);
      const openImports = z.object({ imports: z.array(z.object({ import_key: z.string() })) });
      await expect(admin("GET", "/v1/admin/imports", openImports)).resolves.toEqual({
        imports: [{ import_key: importKey }],
      });
      await system(() =>
        prisma.memoryDocument.deleteMany({ where: { spaceId: office, path: "natura.md" } }),
      );
      const prepared = await base();

      // A failing encrypted archive stops the move after the copy and deletes nothing.
      await failArchive(true);
      await changeOrganizationMemory(deps, owner, { action: "enable" });
      await syncOrganizationMemory(deps, org);
      await expect(settings()).resolves.toMatchObject({
        status: "off",
        migration: { phase: "stopped", reason: "archive_failed" },
      });
      expect(await base()).toEqual(prepared);
      await expect(admin("GET", "/v1/admin/imports", openImports)).resolves.toEqual({
        imports: [],
      });
      const copied = (await officeExport()).documents.map(({ id }) => id).sort();
      expect(copied.length).toBeGreaterThan(0);

      const fetchExport = globalThis.fetch;
      const tampered = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const response = await fetchExport(input, init);
        if (!/\/v1\/admin\/groups\/[^/]+\/export$/.test(String(input)) || !response.ok)
          return response;
        const exported = (await response.json()) as {
          data: { document_revisions: { path: string; masked: boolean; body: string }[] };
        };
        for (const row of exported.data.document_revisions)
          if (row.path === "accessi.md" && row.masked) row.body = "Unexpected export body.";
        return Response.json(exported);
      });
      try {
        await changeOrganizationMemory(deps, owner, { action: "enable" });
        await syncOrganizationMemory(deps, org);
        await expect(settings()).resolves.toMatchObject({
          status: "off",
          migration: {
            phase: "stopped",
            reason: "verification_failed",
            review: expect.arrayContaining([
              expect.objectContaining({ code: "content_changed", title: "accessi.md" }),
            ]),
          },
        });
        expect(await base()).toEqual(prepared);
      } finally {
        tampered.mockRestore();
      }

      // The stopped move rolls back its own copies before it imports again.
      await failArchive(false);
      await changeOrganizationMemory(deps, owner, { action: "enable" });
      await syncOrganizationMemory(deps, org);
      await expect(settings()).resolves.toMatchObject({
        status: "active",
        migration: { direction: "to_arkbrain", phase: "done" },
      });
      const imported = (await officeExport()).documents.map(({ id }) => id).sort();
      expect(imported).toHaveLength(copied.length);
      expect(imported.some((id) => copied.includes(id))).toBe(false);
      expect(await base()).toEqual(emptyBaseCounts);
      const [archive] = await system(
        () => prisma.$queryRaw<{ sha256: string; recorded: string; secret: boolean }[]>`
          SELECT a.sha256, c.settings->'archive'->>'sha256' AS recorded,
            (c.settings->'archive'->>'secret_id') = a.secret_id AS secret
          FROM secondfire_organization_memory_archives a
          JOIN secondfire_organization_memory_connections c USING (organization_id)
          WHERE a.organization_id = ${org} AND a.kind = 'migration'
        `,
      );
      expect(archive).toEqual({
        sha256: archive!.recorded,
        recorded: expect.any(String),
        secret: true,
      });

      const connection = (await spaceMemoryConnection(prisma, office))!;
      const notes = new ArkbrainMemoryStore(prisma, secrets, connection);
      const clients = { scope: "bot" as const, botId: bot.id, path: "clienti.md" };
      expect((await notes.read(clients, context(nora))).documents[0]).toMatchObject({
        content: "Il cliente Rossi paga a 30 giorni.",
        revision: 2,
      });
      const [access] = (await notes.read({ scope: "user", path: "accessi.md" }, context(nora)))
        .documents;
      expect(access).toMatchObject({ masked: true });
      expect(access?.content).not.toContain("invented-secret");
      expect(
        (await notes.read({ scope: "member", botId: bot.id, path: "preferenze.md" }, context(ada)))
          .documents[0]?.content,
      ).toBe("Preferisco risposte brevi.");

      // After active, a new bot and a new space write nothing to the local database.
      const larch = await createBot("Larice");
      const annex = await system(() =>
        prisma.$transaction((tx) =>
          createOwnSpace(tx, { organizationId: org, userId: ada, name: "Archivio Acero" }),
        ),
      );
      await syncOrganizationMemory(deps, org);
      expect(await base()).toEqual(emptyBaseCounts);
      expect(
        (await notes.read({ scope: "bot", botId: larch.id, path: "MEMORY.md" }, context(nora)))
          .documents,
      ).toHaveLength(1);
      expect(
        (await notes.read({ scope: "user", path: "MEMORY.md" }, context(ada, annex))).documents,
      ).toHaveLength(1);

      // Ordinary return: newer Arkbrain text comes back; level 3 goes to a separate archive.
      await notes.commit(
        { ...clients, content: "Il cliente Rossi paga a 45 giorni.", expectedRevision: 2 },
        context(nora),
      );
      await organizationDocuments(prisma, secrets)(
        context(nora),
        (store) =>
          store.write("", {
            scope_id: store.groupScope,
            space_id: store.remoteSpaceId,
            audience: "team",
            labels: ["koala-sheet"],
            metadata: { spaceId: office },
            sensitivity: 3,
            title: "Riservato Acero",
            path: "riservato.md",
            body: "Nota riservata di prova.",
          }),
        true,
      );
      const firstTenant = await linkedRecords();
      const beforeReturn = await tenantContent(firstTenant, key);
      await changeOrganizationMemory(deps, owner, { action: "return" });
      // A bot created during the return gets its first note in Base, counted with the rest.
      const abete = await createBot("Abete");
      await syncOrganizationMemory(deps, org);
      await expect(settings()).resolves.toMatchObject({
        status: "off",
        migration: {
          direction: "to_base",
          phase: "done",
          reason: null,
          review: [],
          total: beforeReturn.documents.length + 1,
          done: beforeReturn.documents.length + 1,
        },
      });
      await system(async () =>
        expect(
          await prisma.memoryDocument.count({ where: { botId: abete.id, path: "MEMORY.md" } }),
        ).toBe(1),
      );
      await assertBaseMemoryImport(prisma, office);
      const returned = await base();
      expect(returned).toMatchObject({ privateNotes: 1, entries: 2 });
      await system(async () => {
        expect(
          await prisma.memoryDocument.findFirstOrThrow({
            where: { spaceId: office, path: "clienti.md" },
          }),
        ).toMatchObject({ botId: bot.id, content: "Il cliente Rossi paga a 45 giorni." });
        expect(await prisma.memoryDocument.count({ where: { path: "riservato.md" } })).toBe(0);
        expect(
          await prisma.memberMemoryDocument.findFirstOrThrow({ where: { spaceId: office } }),
        ).toMatchObject({ memberUserId: ada, content: "Preferisco risposte brevi." });
        expect(
          (await prisma.memorySuggestion.findMany({ where: { spaceId: office } }))
            .map(({ content, status }) => `${status}:${content}`)
            .sort(),
        ).toContain("pending:Ricorda il listino 2027.");
        const entries = await prisma.$queryRaw<{ author_id: string; parent: string | null }[]>`
          SELECT e.author_id, p.author_id AS parent FROM secondfire_pilot_memory_entries e
          LEFT JOIN secondfire_pilot_memory_entries p ON p.id = e.exception_of
          WHERE e.space_id = ${office} ORDER BY e.exception_of NULLS FIRST
        `;
        expect(entries).toEqual([
          { author_id: nora, parent: null },
          { author_id: ada, parent: nora },
        ]);
        const [kept] = await prisma.$queryRaw<{ id: string }[]>`
          SELECT a.id::text FROM secondfire_organization_memory_archives a
          JOIN secondfire_organization_memory_connections c USING (organization_id)
          WHERE a.organization_id = ${org} AND a.kind = 'return'
            AND c.settings->'return_archive'->>'id' = a.id::text
        `;
        expect(kept).toBeDefined();
      });

      // Connecting the same tenant again stops before it touches anything: Arkbrain still holds
      // the whole copy, and nothing in it is deleted.
      await changeOrganizationMemory(deps, owner, { action: "enable" });
      await syncOrganizationMemory(deps, org);
      await expect(settings()).resolves.toMatchObject({
        status: "off",
        migration: { direction: "to_arkbrain", phase: "stopped", reason: "tenant_not_empty" },
      });
      expect(await base()).toEqual(returned);
      expect(await linkedRecords()).toEqual(firstTenant);
      expect(await tenantContent(firstTenant, key)).toEqual(beforeReturn);

      // An empty tenant takes the memory; the first tenant keeps its copy.
      await changeOrganizationMemory(deps, owner, {
        action: "connect",
        baseUrl: url!,
        key: secondKey,
      });
      await syncOrganizationMemory(deps, org);
      await expect(settings()).resolves.toMatchObject({ status: "active" });
      expect(await base()).toEqual(emptyBaseCounts);
      const secondTenant = await linkedRecords();
      const moved = await tenantContent(secondTenant, secondKey);
      expect(moved.documents.length).toBeGreaterThan(0);

      // Cold disconnection on empty tables. Connecting the same tenant again is refused while it
      // holds memory, and the restore stays offered.
      await changeOrganizationMemory(deps, owner, { action: "disconnect", confirm: "disconnect" });
      await expect(settings()).resolves.toMatchObject({
        status: "off",
        migration: null,
        restore: true,
      });
      expect(await base()).toEqual(emptyBaseCounts);
      await changeOrganizationMemory(deps, owner, {
        action: "connect",
        baseUrl: url!,
        key: secondKey,
      });
      await syncOrganizationMemory(deps, org);
      await expect(settings()).resolves.toMatchObject({
        status: "off",
        migration: { phase: "stopped", reason: "tenant_not_empty" },
        restore: true,
      });
      expect(await base()).toEqual(emptyBaseCounts);
      expect(await tenantContent(secondTenant, secondKey)).toEqual(moved);
      await expect(changeOrganizationMemory(deps, owner, { action: "restore" })).resolves.toEqual({
        skipped: 0,
      });
      expect(await base()).toEqual(returned);
      await expect(settings()).resolves.toMatchObject({ status: "off", restore: false });

      // Back to the first tenant: what Koala left there is still checked.
      await changeOrganizationMemory(deps, owner, { action: "connect", baseUrl: url!, key });
      await syncOrganizationMemory(deps, org);
      await expect(settings()).resolves.toMatchObject({
        status: "off",
        migration: { phase: "stopped", reason: "tenant_not_empty" },
      });
      expect(await base()).toEqual(returned);
      expect(await tenantContent(firstTenant, key)).toEqual(beforeReturn);
    } finally {
      await failArchive(false);
      await system(async () => {
        await prisma.organization.deleteMany({ where: { id: org } });
        await prisma.user.deleteMany({ where: { id: { in: [nora, ada, ivo] } } });
      });
      await prisma.$disconnect();
      await schemaOwner.prisma.$disconnect();
      await db.pool.end();
      await schemaOwner.pool.end();
      vi.unstubAllEnvs();
    }
  },
  300_000,
);
