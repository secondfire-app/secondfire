import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createDb, runAsSystem, runAsTenant } from "@rakazo/db";
import { expect, it, vi } from "vitest";
import { SpaceMemoryProviderResolver } from "../../../memory/memory-provider-factory.js";
import { PostgresRealtimeFanout } from "../../../notifications/realtime.js";
import { EncryptedSecretStore } from "../../../secrets/secrets.js";
import {
  changeOrganizationMemory,
  organizationMemorySettings,
} from "./organization-memory-settings.js";
import { startOrganizationMemorySync, syncOrganizationMemory } from "./organization-memory-sync.js";

const url = process.env.KOALA_TEST_ARKBRAIN_URL;
const keyFile = process.env.KOALA_TEST_ARKBRAIN_KEY_FILE;
const enabled = process.env.VERIFY_DATABASE === "1" && process.env.KOALA_PILOT_VERIFY === "1";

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
    vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", "true");
    const directory = <T>(work: () => Promise<T>) => runAsSystem("Studio Acero fixture", work);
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
      await syncOrganizationMemory(deps, org);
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
            FROM koala_organization_memory_links WHERE organization_id = ${org} AND secret_id IS NOT NULL
            ORDER BY space_id, user_id, kind
          `,
        );
      const originalAgents = await agentLinks();
      expect(originalAgents).toHaveLength(5);
      expect(originalAgents.every((agent) => agent.kind.endsWith(":external"))).toBe(true);
      await expect(
        directory(
          () => prisma.$queryRaw`
        SELECT DISTINCT applied_state->>'model_location' AS location,
          (applied_state->>'max_sensitivity')::int AS clearance
        FROM koala_organization_memory_links
        WHERE organization_id = ${org} AND secret_id IS NOT NULL
      `,
        ),
      ).resolves.toEqual([{ location: "external", clearance: 2 }]);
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
            INSERT INTO koala_model_level_blocks (space_id, level) VALUES (${office}, 'privato')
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
        await syncOrganizationMemory(deps, org);
        await syncOrganizationMemory(deps, org);
        expect(patches).toBe(1);
        await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
        const [backoff] = await directory(
          () => prisma.$queryRaw<{ delayed: boolean }[]>`
            SELECT j.run_at = c.retry_after AND j.run_at > now() + interval '40 seconds' AS delayed
            FROM graphile_worker.jobs j JOIN koala_organization_memory_connections c
              ON j.key = 'org-memory-sync:' || c.organization_id
            WHERE c.organization_id = ${org}
          `,
        );
        expect(backoff?.delayed).toBe(true);
        await directory(
          () => prisma.$executeRaw`
          UPDATE koala_organization_memory_connections SET retry_after = now() WHERE organization_id = ${org}
        `,
        );
        await syncOrganizationMemory(deps, org);
        expect(patches).toBe(5);
        // A second level block does not change the grant ceiling once the first exists.
        await runAsTenant(
          owner,
          () => prisma.$executeRaw`
          INSERT INTO koala_model_level_blocks (space_id, level) VALUES (${office}, 'riservato')
        `,
        );
        await syncOrganizationMemory(deps, org);
        expect(patches).toBe(5);
      } finally {
        vi.unstubAllGlobals();
      }
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: true });

      await directory(() =>
        prisma.space.update({ where: { id: office }, data: { pausedAt: new Date() } }),
      );
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
      await syncOrganizationMemory(deps, org);
      await directory(() =>
        prisma.space.update({ where: { id: office }, data: { pausedAt: null } }),
      );
      await syncOrganizationMemory(deps, org);
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: true });
      expect(await agentLinks()).toEqual(originalAgents);

      await directory(() =>
        prisma.user.update({ where: { id: ada }, data: { deactivatedAt: new Date() } }),
      );
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
      await expect(provider.recall(search, { ...context, userId: nora })).resolves.toMatchObject({
        ok: true,
      });
      await syncOrganizationMemory(deps, org);
      await directory(() =>
        prisma.user.update({ where: { id: ada }, data: { deactivatedAt: null } }),
      );
      await syncOrganizationMemory(deps, org);
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: true });

      expect(await agentLinks()).toEqual(originalAgents);
      vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", "false");
      await runAsTenant(
        owner,
        () => prisma.$executeRaw`
        INSERT INTO koala_model_level_blocks (space_id, level) VALUES (${office}, 'pubblico')
      `,
      );
      await expect(syncOrganizationMemory(deps, org)).rejects.toThrow();
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
      vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", "true");
      await startOrganizationMemorySync(deps, realtime);
      await expect
        .poll(
          () =>
            directory(
              () => prisma.$queryRaw`
          SELECT 1 FROM koala_organization_memory_connections
          WHERE organization_id = ${org} AND revision = synced_revision
        `,
            ),
          { timeout: 10_000 },
        )
        .toHaveLength(1);
      await expect(
        provider.recall(search, { ...context, modelLocation: "local" }),
      ).resolves.toMatchObject({ ok: false });
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
      await runAsTenant(
        owner,
        () => prisma.$executeRaw`
        DELETE FROM koala_model_level_blocks WHERE space_id = ${office} AND level = 'pubblico'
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

      await changeOrganizationMemory(deps, owner, { action: "rotate" });
      const old = await fetch(`${url}/v1/admin/tenant`, {
        headers: { authorization: `Bearer ${key}` },
      });
      expect(old.status).toBe(401);
      expect((await resolve.resolve(office))?.provider.connectionIdentity).toBe(
        provider.connectionIdentity,
      );
      await directory(() => prisma.spaceMember.delete({ where: { spaceId_userId: member } }));
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });
      await syncOrganizationMemory(deps, org);
      await expect(provider.recall(search, context)).resolves.toMatchObject({ ok: false });

      const tenantLinks = await runAsTenant(
        owner,
        () => prisma.$queryRaw`SELECT * FROM koala_organization_memory_links`,
      );
      expect(tenantLinks).toEqual([]);
      await expect(organizationMemorySettings(deps, owner)).resolves.toMatchObject({
        enabled: true,
      });
      await changeOrganizationMemory(deps, owner, { action: "disable" });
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
  60_000,
);
