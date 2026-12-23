import { randomUUID } from "node:crypto";
import type { Actor, PageCollectionChange } from "@rakazo/contracts";
import { GUEST_PAGE_LISTS_REFUSAL } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  createCollection,
  createDb,
  createThreadEvents,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
  saveCollectionRecord,
} from "@rakazo/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { followPageCollections, pageCollections } from "./page-collections.js";
import { setPageVisibility } from "./pages.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);

describe.skipIf(!enabled)("guests and lists on a Space page (PostgreSQL)", () => {
  let prisma: PrismaClient;
  let system: PrismaClient;
  let close: () => Promise<void>;
  let users: string[] = [];
  let owner: Actor;
  let organizationId: string;
  let pageId: string;
  let recordId: string;

  beforeAll(() => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    system = asSystem(prisma);
    close = async () => {
      await prisma.$disconnect();
      await db.pool.end();
    };
  });
  afterAll(() => close?.());

  async function person() {
    const identity = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, { provider: "test", address: `guests-${randomUUID()}` }),
    );
    users.push(identity.userId);
    return { actor: { spaceId: identity.spaceId, userId: identity.userId } as Actor, identity };
  }

  /** Joining the organization joins its first Space; the role decides guest or member. */
  async function teammate() {
    const { actor } = await person();
    await system.member.create({
      data: {
        id: randomUUID(),
        organizationId,
        userId: actor.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
    return actor;
  }
  const becomeGuest = (actor: Actor) =>
    system.member.updateMany({
      where: { organizationId, userId: actor.userId },
      data: { role: "guest" },
    });

  beforeEach(async () => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    const { actor, identity } = await person();
    owner = actor;
    ({ organizationId } = await system.space.findUniqueOrThrow({
      where: { id: owner.spaceId },
    }));
    const collection = await runAsSystem("test fixture", () =>
      createCollection(prisma, owner, {
        name: "Expenses",
        memberOnly: true,
        fields: [{ id: "title", name: "What", type: "text", primary: true }],
      }),
    );
    ({ id: recordId } = await runAsSystem("test fixture", () =>
      saveCollectionRecord(prisma, owner, {
        collectionId: collection.id,
        values: { title: "Lunch" },
      }),
    ));
    const declared = JSON.stringify({
      expenses: { collection: collection.id, allow: ["create", "update", "delete"] },
    });
    const source = `/* page-sources ${declared} */\nexport default () => <Page title="Expenses" />;`;
    ({ id: pageId } = await system.page.create({
      data: {
        spaceId: owner.spaceId,
        userId: owner.userId,
        memberUserId: owner.userId,
        botId: identity.botId,
        title: "Expenses",
        versions: { create: { version: 1, title: "Expenses", source, code: "", abilities: [] } },
      },
    }));
    await runAsTenant(owner, () =>
      setPageVisibility(
        {
          prisma,
          webOrigin: "https://rakazo.test",
          events: createThreadEvents(prisma),
        } as Parameters<typeof setPageVisibility>[0],
        owner,
        { pageId, visibility: "people", spaceAccess: "edit" },
        new AbortController().signal,
      ),
    );
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    for (const userId of users) {
      const spaces = await system.spaceMember.findMany({ where: { userId } });
      await system.page.deleteMany({ where: { userId } });
      await system.messagingIdentity.deleteMany({ where: { userId } });
      await system.organization.deleteMany({
        where: { id: { in: spaces.map(({ spaceId }) => spaceId) } },
      });
    }
    await system.user.deleteMany({ where: { id: { in: users } } });
    users = [];
  });

  const service = () => pageCollections({ prisma, events: createThreadEvents(prisma) });
  const read = (viewer: Actor) =>
    runAsTenant(viewer, () => service().read(viewer, { pageId, sourceId: "expenses" }));
  const write = (viewer: Actor, change: PageCollectionChange) =>
    runAsTenant(viewer, () => service().write(viewer, { pageId, sourceId: "expenses", change }));
  const firstSignal = async (viewer: Actor) => {
    const signals = followPageCollections(
      { prisma, events: createThreadEvents(prisma) },
      viewer,
      pageId,
      new AbortController().signal,
    );
    try {
      return (await signals.next()).value;
    } finally {
      await signals.return(undefined);
    }
  };

  it("refuses a guest every read, change and live signal, by the role they have now", async () => {
    const member = await teammate();
    expect(await read(member)).toMatchObject({ records: [{ id: recordId }] });
    expect(await firstSignal(member)).toEqual({ type: "tick" });

    await becomeGuest(member);
    await expect(read(member)).rejects.toThrow(GUEST_PAGE_LISTS_REFUSAL);
    for (const change of [
      { kind: "create", clientNonce: randomUUID(), values: { title: "Taxi" } },
      { kind: "update", recordId, values: { title: "Dinner" } },
      { kind: "delete", recordId },
    ] as const)
      await expect(write(member, change)).rejects.toThrow(GUEST_PAGE_LISTS_REFUSAL);
    await expect(firstSignal(member)).rejects.toThrow(GUEST_PAGE_LISTS_REFUSAL);
    expect((await read(owner)).records).toMatchObject([{ values: { title: "Lunch" } }]);
  });

  it("closes a page's lists to its readers once its owner is a guest", async () => {
    const member = await teammate();
    await becomeGuest(owner);
    await expect(read(member)).rejects.toThrow();
    await expect(read(owner)).rejects.toThrow(GUEST_PAGE_LISTS_REFUSAL);
  });

  it("leaves lists as they were for guests when the pilot is off", async () => {
    const member = await teammate();
    await becomeGuest(member);
    vi.stubEnv("SECONDFIRE_PILOT", "0");
    expect(await read(member)).toMatchObject({ records: [{ id: recordId }] });
  });
});
