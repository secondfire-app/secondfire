import { randomUUID } from "node:crypto";
import type { Actor, CompanyRequestCursor } from "@secondfire/contracts";
import { otherRequests } from "@secondfire/core/secondfire-home";
import {
  asSystem,
  createDb,
  createOrganizationForUser,
  createRepos,
  listMemberOrganizations,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import { runWithWebAliasAccess } from "@secondfire/secondfire/web-alias-access";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readCompanyRequests } from "./secondfire-company-requests.js";
import { readCompanyTotals } from "./secondfire-company-totals.js";

const url = process.env.DATABASE_URL;
describe.skipIf(!url || process.env.VERIFY_DATABASE !== "1")(
  "Requests in the other Spaces of this company",
  () => {
    let db: ReturnType<typeof createDb>;
    let owner: Actor;
    let colleague: Actor;
    let prisma: ReturnType<typeof createDb>["prisma"];
    let system: typeof prisma;
    const organizations: string[] = [];
    beforeEach(async () => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      db ??= createDb(url!);
      prisma = db.prisma;
      system = asSystem(prisma);
      const person = async (): Promise<Actor> => {
        const identity = await runAsSystem("Other Space test", () =>
          provisionMessagingIdentity(prisma, {
            provider: "test",
            address: `company-${randomUUID()}`,
          }),
        );
        organizations.push(identity.spaceId);
        return {
          userId: identity.userId,
          spaceId: identity.spaceId,
          email: "worker@example.test",
          isDeploymentOwner: false,
        };
      };
      owner = await person();
      colleague = await person();
    });
    afterEach(async () => {
      vi.unstubAllEnvs();
      const ids = [owner.userId, colleague.userId];
      await system.messagingIdentity.deleteMany({ where: { userId: { in: ids } } });
      await system.organization.deleteMany({ where: { id: { in: organizations.splice(0) } } });
      await system.user.deleteMany({ where: { id: { in: ids } } });
    });
    afterAll(async () => {
      await db.prisma.$disconnect();
      await db.pool.end();
    });

    async function addMember(person: Actor, organizationId: string, spaceId: string) {
      await system.member.upsert({
        where: { organizationId_userId: { organizationId, userId: person.userId } },
        update: {},
        create: {
          id: randomUUID(),
          role: "member",
          userId: person.userId,
          organizationId,
          createdAt: new Date(),
        },
      });
      await system.spaceMember.upsert({
        where: { spaceId_userId: { spaceId, userId: person.userId } },
        update: {},
        create: {
          id: randomUUID(),
          role: "member",
          userId: person.userId,
          organizationId,
          spaceId,
          createdAt: new Date(),
        },
      });
    }
    async function space(name: string, creator = owner) {
      const organizationId = creator.spaceId;
      const spaceId = randomUUID();
      await system.space.create({
        data: {
          id: spaceId,
          name,
          organizationId,
          createdByUserId: creator.userId,
        },
      });
      await system.spaceMember.create({
        data: {
          id: randomUUID(),
          role: "owner",
          userId: creator.userId,
          organizationId,
          spaceId,
          createdAt: new Date(),
        },
      });
      return { ...creator, spaceId };
    }
    async function bot(actor: Actor) {
      const bot = await runAsTenant(actor, () =>
        createRepos(prisma).createBot(actor, {
          name: "Orders",
          description: "",
          instructions: "",
          notifyOnFinish: false,
        }),
      );
      return { spaceId: actor.spaceId, botId: bot.id, threadId: bot.threadId! };
    }
    type Source = Awaited<ReturnType<typeof bot>>;
    async function cards(source: Source, count: number, person = owner, first = 100) {
      const run = await system.run.create({
        data: {
          ...source,
          userId: person.userId,
          prompt: "Choose",
          status: "waiting_input",
          trigger: "user",
        },
      });
      const createdAt = new Date("2027-01-12T10:00:00Z");
      await system.message.createMany({
        data: Array.from({ length: count }, (_, n) => ({
          threadId: source.threadId,
          botId: source.botId,
          seq: first + n,
          createdAt,
          role: "bot",
          runId: run.id,
          blocks: [
            {
              kind: "ask",
              status: "pending",
              text: `Check ${first + n}`,
              detail: "For the original card only",
            },
          ],
        })),
      });
    }
    const read = (actor: Actor, cursor?: CompanyRequestCursor) =>
      runAsTenant(actor, () => readCompanyRequests(prisma, actor, cursor));
    const all = (actor: Actor) => otherRequests((cursor) => read(actor, cursor));

    it("distinguishes the owner's signup Space from another company named Personal", async () => {
      const manual = await runAsSystem("Create a second company", () =>
        createOrganizationForUser(prisma, { userId: owner.userId, name: "Personal" }),
      );
      organizations.push(manual.id);
      await addMember(colleague, owner.spaceId, owner.spaceId);
      const list = (actor: Actor) =>
        runAsSystem("List visible companies", () => listMemberOrganizations(prisma, actor));
      const { organizations: mine } = await list(owner);
      expect(mine.filter((item) => item.fromSignup).map((item) => item.id)).toEqual([
        owner.spaceId,
      ]);
      expect(mine.find((item) => item.id === manual.id)?.name).toBe("Personal");
      const shared = (await list(colleague)).organizations.find(
        (item) => item.id === owner.spaceId,
      );
      expect(shared).toBeDefined();
      expect(shared?.fromSignup).toBeUndefined();
    });

    it("keeps a warning outside a short link and never cuts through a drawn code", async () => {
      const source = await bot(await space("Orders"));
      await cards(source, 1);
      const text = "A".repeat(155);
      const { id } = await system.message.findFirstOrThrow({
        where: { threadId: source.threadId, seq: 100 },
        select: { id: true },
      });
      await system.message.update({
        where: { id },
        data: { blocks: [{ kind: "ask", status: "pending", text: `${text}\u202eabc.exe` }] },
      });
      const links = await all(owner);
      expect(links).toEqual([expect.objectContaining({ title: text, marked: true })]);
      expect(JSON.stringify(links)).not.toContain("\u202e");
    });

    it("uses the current company, skips the open Space and hides paused or deleting Spaces", async () => {
      const orders = await space("Orders");
      const external = await space("Outside", colleague);
      await addMember(owner, colleague.spaceId, external.spaceId);
      await cards(await bot(orders), 1);
      await cards(await bot(external), 2);
      await cards(await bot(owner), 3);
      const links = await all(owner);
      expect(links).toHaveLength(1);
      expect(links?.[0]).toMatchObject({
        spaceId: orders.spaceId,
        spaceName: "Orders",
        kind: "card",
        title: "Check 100",
      });
      expect(JSON.stringify(links)).not.toContain("For the original card only");
      expect(await all(orders)).toHaveLength(3);
      expect(await all({ ...owner, spaceId: external.spaceId })).toEqual([]);
      await system.space.update({ where: { id: orders.spaceId }, data: { pausedAt: new Date() } });
      expect(await all(owner)).toEqual([]);
      expect(await read(orders)).toBeNull();
      await system.space.update({
        where: { id: orders.spaceId },
        data: { pausedAt: null, deletingAt: new Date() },
      });
      expect(await all(owner)).toEqual([]);
      expect(await read(orders)).toBeNull();
    });

    it("can see a shared bot but never lists someone else’s answer or computer request", async () => {
      const orders = await space("Orders");
      await addMember(colleague, owner.spaceId, owner.spaceId);
      const guest = { ...colleague, spaceId: owner.spaceId };
      const source = await bot(orders);
      await cards(source, 1);
      await system.run.create({
        data: {
          ...source,
          userId: owner.userId,
          prompt: "Pause",
          status: "waiting_takeover",
          trigger: "user",
        },
      });
      expect(await all(guest)).toEqual([]);
      await addMember(colleague, owner.spaceId, source.spaceId);
      expect(await all(guest)).toEqual([]);
      await cards(source, 1, colleague, 102);
      expect(await all(guest)).toMatchObject([{ kind: "card", title: "Check 102" }]);
      expect(await all(owner)).toMatchObject([
        { kind: "screen" },
        { kind: "card", title: "Check 100" },
      ]);
      await system.$executeRaw`INSERT INTO secondfire_restricted_memory_threads (thread_id) VALUES (${source.threadId})`;
      expect((await all(guest))?.[0]).not.toHaveProperty("title");
      await system.bot.update({ where: { id: source.botId }, data: { archivedAt: new Date() } });
      expect(await all(guest)).toEqual([]);
    });

    it.each(["restricted bot", "private chat", "reserved history"])(
      "discards the first page when access changes between pages (%s)",
      async (change) => {
        const source = await bot(await space("Orders"));
        await addMember(colleague, owner.spaceId, owner.spaceId);
        await addMember(colleague, owner.spaceId, source.spaceId);
        const guest = { ...colleague, spaceId: owner.spaceId };
        await cards(source, 101, colleague);
        const first = await read(guest);
        expect(first?.sources[0]?.requests).toHaveLength(100);
        expect(first?.sources[0]?.requests[0]).toHaveProperty("title");
        expect(first?.next).toBeDefined();
        if (change === "reserved history") {
          await system.$executeRaw`INSERT INTO secondfire_restricted_memory_threads (thread_id) VALUES (${source.threadId})`;
        } else {
          await system.bot.update({
            where: { id: source.botId },
            data:
              change === "restricted bot"
                ? { access: "selected" }
                : { conversationMode: "private" },
          });
        }
        const result = await otherRequests((cursor) =>
          cursor ? read(guest, cursor) : Promise.resolve(first),
        );
        expect(result).toBeNull();
        const fresh = await all(guest);
        if (change === "reserved history") {
          expect(fresh).toHaveLength(101);
          expect(fresh?.every((row) => !("title" in row))).toBe(true);
        } else expect(fresh).toEqual([]);
      },
    );

    it("rechecks a previous bot when the cursor moves on to a fifth Space", async () => {
      await addMember(colleague, owner.spaceId, owner.spaceId);
      const guest = { ...colleague, spaceId: owner.spaceId };
      for (let i = 0; i < 5; i++) {
        const source = await bot(await space(`Office ${i}`));
        await addMember(colleague, owner.spaceId, source.spaceId);
        await cards(source, 1, colleague);
      }
      const first = await read(guest);
      expect(first?.sources).toHaveLength(4);
      expect(first?.next).toBeDefined();
      const id = first!.sources[0]!.requests[0]!.botId;
      await system.bot.update({ where: { id }, data: { access: "selected" } });
      expect(await read(guest, first!.next)).toBeNull();
      expect(await all(guest)).toHaveLength(4);
    });

    it("drops the entire set after a revocation and rejects a substituted cursor or company", async () => {
      const source = await bot(await space("Orders"));
      await cards(source, 101);
      const first = await read(owner);
      expect(first?.sources[0]?.requests).toHaveLength(100);
      expect(first?.next).toBeDefined();
      expect(await read(owner, { ...first!.next!, spaceId: colleague.spaceId })).toBeNull();
      expect(await read(owner, { ...first!.next!, sources: [] })).toBeNull();
      expect(await read(owner, { ...first!.next!, sources: [colleague.spaceId] })).toBeNull();
      expect(await read(colleague, first!.next)).toBeNull();
      const result = await otherRequests(async (cursor) => {
        if (!cursor) return first;
        await system.spaceMember.delete({
          where: { spaceId_userId: { spaceId: source.spaceId, userId: owner.userId } },
        });
        return read(owner, cursor);
      });
      expect(result).toBeNull();
      expect(await all(owner)).toEqual([]);
      expect(await all({ ...owner, spaceId: source.spaceId })).toBeNull();
    });

    it("returns all 501 simultaneous requests across six Spaces without counting the active Space twice", async () => {
      const spaces = [];
      for (let i = 0; i < 6; i++) {
        const source = await bot(await space(`Office ${i}`));
        await cards(source, i === 0 ? 496 : 1);
        spaces.push(source.spaceId);
      }
      const links = await all(owner);
      expect(links?.length).toBe(501);
      expect(new Set(links?.map((link) => link.spaceId))).toEqual(new Set(spaces));
      expect(new Set(links?.map((link) => link.kind === "card" && link.id)).size).toBe(501);
    }, 30_000);

    const now = new Date("2027-01-12T13:20:00Z");
    const counts = (actor: Actor, cursor?: { spaceId: string; scope: string }) =>
      runAsTenant(actor, () =>
        readCompanyTotals(prisma, actor, { cursor, timezone: "Europe/Rome" }, now),
      );

    const preview = (actor: Actor) =>
      runAsTenant(actor, () =>
        readCompanyTotals(prisma, actor, { preview: true, timezone: "Europe/Rome" }, now),
      );

    it("reads a bounded set of visible jobs only when Home opens the company", async () => {
      const orders = await space("Orders");
      const source = await bot(orders);
      const work = { ...source, userId: owner.userId, trigger: "user", prompt: "Check orders" };
      const starts = new Date(now.getTime() - 70_000);
      await system.run.createMany({
        data: [
          ...Array.from({ length: 11 }, (_, i) => ({
            ...work,
            status: "completed",
            completedAt: new Date(now.getTime() - i * 60_000),
          })),
          { ...work, trigger: "helper", status: "completed", completedAt: now },
          { ...work, status: "running", startedAt: starts },
        ],
      });
      const base = (await counts(owner))!.spaces.find((s) => s.spaceId === orders.spaceId)!;
      expect(base).toMatchObject({ today: 11, working: 1 });
      expect(base).not.toHaveProperty("preview");
      const selected = (await preview(owner))!.spaces.find((s) => s.spaceId === orders.spaceId)!;
      expect(selected).toMatchObject(base);
      expect(selected.preview?.working).toEqual([
        {
          botId: source.botId,
          threadId: source.threadId,
          groupId: null,
          startedAt: starts.toISOString(),
          computer: false,
          label: "Check orders",
        },
      ]);
      const rows = selected.preview!.finished;
      expect(rows).toHaveLength(8);
      expect(rows[0]?.completedAt).toBe(now.toISOString());
      expect(rows.at(-1)?.completedAt).toBe(new Date(now.getTime() - 7 * 60_000).toISOString());
      expect(rows.every((row) => row.botId === source.botId && !row.label)).toBe(true);
    });

    it("never exports a private activity or result to a member who cannot see the bot", async () => {
      const orders = await space("Orders");
      await addMember(colleague, owner.spaceId, orders.spaceId);
      const source = await bot(orders);
      await system.bot.update({ where: { id: source.botId }, data: { access: "selected" } });
      const work = { ...source, userId: owner.userId, trigger: "user", prompt: "Deliver samples" };
      await system.run.createMany({
        data: [
          { ...work, status: "completed", completedAt: now },
          { ...work, status: "running", startedAt: now },
        ],
      });
      const everyone = await preview(owner);
      expect(
        everyone?.spaces.find((s) => s.spaceId === orders.spaceId)?.preview?.finished,
      ).toHaveLength(1);
      const peer = await preview({ ...colleague, spaceId: orders.spaceId });
      expect(peer?.spaces.find((s) => s.spaceId === orders.spaceId)?.preview).toEqual({
        working: [],
        finished: [],
      });
      expect(JSON.stringify(peer)).not.toContain(source.threadId);
      expect(JSON.stringify(peer)).not.toContain(work.prompt);
    });

    it("counts people once and shows the same local day, jobs and automations in every Space", async () => {
      const orders = await space("Orders");
      await addMember(colleague, owner.spaceId, orders.spaceId);
      await addMember(colleague, owner.spaceId, owner.spaceId);
      const outside = await space("Other company", colleague);
      await addMember(owner, colleague.spaceId, outside.spaceId);
      const work = { ...(await bot(orders)), userId: owner.userId, prompt: "Internal" };
      const routine = await system.routine.create({ data: { ...work, name: "Totals", crons: [] } });
      await system.run.createMany({
        data: [
          {
            ...work,
            status: "completed",
            completedAt: new Date("2027-01-11T23:10:00Z"),
            trigger: "user",
          },
          {
            ...work,
            status: "completed",
            completedAt: now,
            trigger: "routine",
            routineId: routine.id,
          },
          { ...work, status: "completed", completedAt: now, trigger: "helper" },
          { ...work, status: "running", trigger: "user" },
          { ...work, status: "queued", trigger: "user" },
        ],
      });
      const result = await counts(owner);
      expect(result?.day).toBe("2027-01-12");
      expect(result?.people).toBe(2);
      expect(result?.spaces.map((s) => s.spaceId).sort()).toEqual(
        [owner.spaceId, orders.spaceId].sort(),
      );
      const row = result?.spaces.find((s) => s.spaceId === orders.spaceId);
      expect(row).toMatchObject({ name: "Orders", today: 2, working: 1, people: 2, bots: 1 });
      expect(row?.automations[8]).toBe(1);
      expect(JSON.stringify(result)).not.toContain("Internal");

      await system.threadRead.upsert({
        where: { threadId_userId: { threadId: work.threadId, userId: owner.userId } },
        update: { snoozedUntil: new Date(now.getTime() + 60000) },
        create: {
          threadId: work.threadId,
          spaceId: orders.spaceId,
          userId: owner.userId,
          snoozedUntil: new Date(now.getTime() + 60000),
        },
      });
      expect((await counts(owner))?.spaces.find((s) => s.spaceId === orders.spaceId)?.working).toBe(
        0,
      );
      expect(
        (await preview(owner))?.spaces.find((s) => s.spaceId === orders.spaceId)?.preview?.working,
      ).toEqual([]);
    });

    it("keeps a private bot and its results out of a colleague’s totals", async () => {
      const orders = await space("Orders");
      await addMember(colleague, owner.spaceId, orders.spaceId);
      const source = await bot(orders);
      await system.bot.update({ where: { id: source.botId }, data: { access: "selected" } });
      await system.run.create({
        data: {
          ...source,
          status: "completed",
          completedAt: now,
          userId: owner.userId,
          trigger: "user",
          prompt: "Internal",
        },
      });
      const peer = await counts({ ...colleague, spaceId: orders.spaceId });
      // Joining this organization also enrolls a member in its default Space.
      expect(peer?.spaces.map((s) => s.spaceId).sort()).toEqual(
        [owner.spaceId, orders.spaceId].sort(),
      );
      expect(peer?.spaces.find((s) => s.spaceId === orders.spaceId)).toMatchObject({
        bots: 0,
        today: 0,
      });
      expect(peer?.spaces.reduce((sum, s) => sum + s.today, 0)).toBe(0);
      expect((await counts(orders))?.spaces.find((s) => s.spaceId === orders.spaceId)?.today).toBe(
        1,
      );
    });

    it("invalidates earlier totals if access changes between pages", async () => {
      for (let i = 0; i < 5; i++) await space(`Department ${i}`);
      const first = await counts(owner);
      expect(first?.spaces).toHaveLength(4);
      const page = await counts(owner, first!.next!);
      expect(page?.spaces).toHaveLength(2);
      expect(page?.people).toBeUndefined();
      expect(await counts(colleague, first!.next!)).toBeNull();
      const revoked = first!.spaces.find((s) => s.spaceId !== owner.spaceId)!;
      await system.space.update({ where: { id: revoked.spaceId }, data: { pausedAt: now } });
      expect(await counts(owner, first!.next!)).toBeNull();
    });

    it("stays inside the single Space allowed by an alias even for a company owner", async () => {
      await cards(await bot(await space("Orders")), 1);
      expect(await all(owner)).toHaveLength(1);
      const config = {
        host: "team.example.test",
        origin: "https://team.example.test",
        organizationId: owner.spaceId,
        spaceId: owner.spaceId,
        allowedUserIds: new Set([owner.userId]),
      };
      expect(await runWithWebAliasAccess(config, () => all(owner))).toEqual([]);
      expect(await runWithWebAliasAccess(config, () => counts(owner))).toBeNull();
      expect(await runWithWebAliasAccess(config, () => preview(owner))).toBeNull();
    });
  },
);
