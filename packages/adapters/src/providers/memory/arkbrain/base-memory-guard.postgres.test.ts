import { randomUUID } from "node:crypto";
import { pollUntil } from "@secondfire/core/retry";
import { deferred } from "@secondfire/core/test-async";
import { createDb, createRepos, runAsSystem, runAsTenant } from "@secondfire/db";
import { writePilotEntries } from "@secondfire/secondfire/memory/base-entries-transfer";
import { expect, it, vi } from "vitest";
import { EncryptedSecretStore } from "../../../secrets/secrets.js";
import { holdMemoryMove } from "./arkbrain-memory-transition.js";
import { saveMemoryCredential } from "./organization-memory.js";

const enabled =
  process.env.VERIFY_DATABASE === "1" &&
  (process.env.SECONDFIRE_PILOT_VERIFY ?? process.env.KOALA_PILOT_VERIFY) === "1";

it.skipIf(!enabled)(
  "keeps Studio Acero Base memory still while it moves, without deadlocking the move",
  async () => {
    const db = createDb(process.env.DATABASE_URL!);
    const prisma = db.prisma;
    const secrets = new EncryptedSecretStore(randomUUID());
    const org = randomUUID();
    const office = randomUUID();
    const nora = randomUUID();
    const owner = { spaceId: office, userId: nora };
    const system = <T>(work: () => Promise<T>) => runAsSystem("Studio Acero fixture", work);
    vi.stubEnv("KOALA_PILOT", "1");
    try {
      await system(async () => {
        await prisma.organization.create({
          data: { id: org, name: "Studio Acero", slug: org, createdAt: new Date() },
        });
        await prisma.space.create({
          data: { id: office, organizationId: org, name: "Ufficio", isDefault: true },
        });
        await prisma.user.create({
          data: { id: nora, name: "Nora", email: `${nora}@example.test` },
        });
        await prisma.member.create({
          data: {
            id: randomUUID(),
            userId: nora,
            organizationId: org,
            role: "owner",
            createdAt: new Date(),
          },
        });
        await prisma.spaceMember.upsert({
          where: { spaceId_userId: owner },
          create: {
            id: randomUUID(),
            ...owner,
            role: "owner",
            organizationId: org,
            createdAt: new Date(),
          },
          update: { role: "owner" },
        });
      });
      const bot = await runAsTenant(owner, () =>
        createRepos(prisma).createBot(
          { ...owner, email: "nora@example.test", isDeploymentOwner: false },
          { name: "Cedro", description: "", instructions: "", notifyOnFinish: false },
        ),
      );
      const entryId = randomUUID();
      const { note, privateNote } = await system(() =>
        prisma.$transaction(async (tx) => {
          const note = await tx.memoryDocument.create({
            data: {
              spaceId: office,
              userId: nora,
              scope: "user",
              path: "clienti.md",
              content: "A",
            },
          });
          await tx.memoryRevision.create({
            data: { documentId: note.id, revision: 1, content: "A" },
          });
          const privateNote = await tx.memberMemoryDocument.create({
            data: {
              spaceId: office,
              botId: bot.id,
              memberUserId: nora,
              path: "p.md",
              content: "B",
            },
          });
          await tx.memberMemoryRevision.create({
            data: { documentId: privateNote.id, revision: 1, content: "B" },
          });
          await tx.memorySuggestion.create({
            data: { spaceId: office, botId: bot.id, proposerUserId: nora, content: "C" },
          });
          await writePilotEntries(prisma, tx, [
            {
              id: entryId,
              spaceId: office,
              authorId: nora,
              kind: "rule",
              exceptionOf: null,
              revisions: [
                {
                  id: randomUUID(),
                  revision: 1,
                  title: "Fatture",
                  body: "Le fatture partono in PDF.",
                  state: "active",
                  editorId: nora,
                  createdAt: new Date().toISOString(),
                },
              ],
            },
          ]);
          const secretId = await saveMemoryCredential(tx, secrets, org, "invented-key", {
            ...owner,
            organizationId: org,
            operationId: "acero",
            traceId: "acero",
            signal: new AbortController().signal,
          });
          await tx.$executeRaw`
            INSERT INTO secondfire_organization_memory_connections
              (organization_id, provider, base_url, tenant_id, secret_id, status, settings, revision)
            VALUES (${org}, 'arkbrain', 'https://arkbrain.example.test', gen_random_uuid(), ${secretId},
              'migrating', '{}'::jsonb, 1)
          `;
          return { note, privateNote };
        }),
      );

      // Every change to Base memory waits for the move: inserts, updates of any column, deletes.
      for (const change of [
        () =>
          prisma.$executeRaw`UPDATE memory_revisions SET content = 'X' WHERE "documentId" = ${note.id}`,
        () =>
          prisma.$executeRaw`UPDATE memory_documents SET path = 'altro.md' WHERE id = ${note.id}`,
        () => prisma.$executeRaw`DELETE FROM memory_documents WHERE id = ${note.id}`,
        () =>
          prisma.$executeRaw`UPDATE member_memory_revisions SET content = 'X' WHERE "documentId" = ${privateNote.id}`,
        () => prisma.$executeRaw`DELETE FROM member_memory_documents WHERE id = ${privateNote.id}`,
        () => prisma.$executeRaw`DELETE FROM memory_suggestions WHERE "spaceId" = ${office}`,
        () =>
          prisma.$executeRaw`UPDATE secondfire_pilot_memory_revisions SET title = 'X' WHERE entry_id = ${entryId}::uuid`,
        () =>
          prisma.$executeRaw`DELETE FROM secondfire_pilot_memory_revisions WHERE entry_id = ${entryId}::uuid`,
        () =>
          prisma.$executeRaw`DELETE FROM secondfire_pilot_memory_entries WHERE id = ${entryId}::uuid`,
      ])
        await expect(system(change)).rejects.toThrow("Organization memory is kept in Arkbrain");

      // A writer that arrives while the move closes waits before it locks a row: no deadlock. It
      // runs in a transaction, because a lone statement that loses a deadlock is retried unseen.
      const locked = deferred();
      const release = deferred();
      const closing = system(() =>
        prisma.$transaction(
          async (tx) => {
            await holdMemoryMove(tx, org);
            locked.resolve();
            await release.promise;
            return tx.memoryDocument.deleteMany({ where: { id: note.id } });
          },
          { timeout: 30_000 },
        ),
      );
      await locked.promise;
      const writing = system(() =>
        prisma.$transaction(
          (tx) => tx.$executeRaw`UPDATE memory_documents SET content = 'Y' WHERE id = ${note.id}`,
        ),
      );
      await pollUntil(
        async () => {
          const [row] = await system(
            () => prisma.$queryRaw<{ waiting: number }[]>`
              SELECT count(*)::int AS waiting FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
            `,
          );
          return row!.waiting > 0;
        },
        { intervalMs: 20, timeoutMs: 10_000, waitingFor: "the writer to wait for the move" },
      );
      release.resolve();
      await expect(closing).resolves.toEqual({ count: 1 });
      await expect(writing).resolves.toBe(0);

      // Removing the bot as a whole still removes its Base memory.
      await system(() => prisma.bot.delete({ where: { id: bot.id } }));
      expect(
        await system(() => prisma.memberMemoryDocument.count({ where: { spaceId: office } })),
      ).toBe(0);
    } finally {
      await system(async () => {
        await prisma.organization.deleteMany({ where: { id: org } });
        await prisma.user.deleteMany({ where: { id: nora } });
      });
      await prisma.$disconnect();
      await db.pool.end();
      vi.unstubAllEnvs();
    }
  },
  60_000,
);
