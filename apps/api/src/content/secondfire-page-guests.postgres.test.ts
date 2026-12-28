import { randomUUID } from "node:crypto";
import type { Actor, PageCollectionChange } from "@secondfire/contracts";
import { GUEST_PAGE_LISTS_REFUSAL } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createCollection,
  createDb,
  createThreadEvents,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
  saveCollectionRecord,
} from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPageReview, grantPage, listPageReviews } from "./page-collaboration.js";
import { OUTSIDE_SHARING_REFUSAL } from "./page-collection-sharing.js";
import { followPageCollections, pageCollections } from "./page-collections.js";
import { storedPageBinding } from "./page-source.js";
import { setPageVisibility } from "./pages.js";

import { listSidebarPins, pinSidebarTarget } from "./sidebar-pins.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);

describe.skipIf(!enabled)("guests and pages shared with the Space (PostgreSQL)", () => {
  let prisma: PrismaClient;
  let system: PrismaClient;
  let close: () => Promise<void>;
  let users: string[] = [];
  let owner: Actor;
  let botId: string;
  let organizationId: string;
  let listId: string;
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
    const email = `${identity.userId}@secondfire.test`.toLowerCase();
    await system.user.update({
      where: { id: identity.userId },
      data: { email, emailVerified: true },
    });
    const actor = { spaceId: identity.spaceId, userId: identity.userId, email } as Actor;
    return { actor, botId: identity.botId, email };
  }

  /** Joining the organization joins its first Space; the role decides guest or member. */
  async function teammate(role: "member" | "guest" = "member") {
    const created = await person();
    await system.member.create({
      data: {
        id: randomUUID(),
        organizationId,
        userId: created.actor.userId,
        role,
        createdAt: new Date(),
      },
    });
    return created;
  }
  const becomeGuest = (actor: Actor) =>
    system.member.updateMany({
      where: { organizationId, userId: actor.userId },
      data: { role: "guest" },
    });

  /** A page in the owner's Space, made in a shared chat, that connects to the Space's list. */
  async function savePage(by: Actor) {
    const declared = JSON.stringify({
      expenses: { collection: listId, allow: ["create", "update", "delete"] },
    });
    const source = `/* page-sources ${declared} */\nexport default () => <Page title="Expenses" />;`;
    const page = await system.page.create({
      data: {
        spaceId: owner.spaceId,
        userId: by.userId,
        memberUserId: null,
        botId,
        title: "Expenses",
        versions: { create: { version: 1, title: "Expenses", source, code: "", abilities: [] } },
      },
    });
    return page.id;
  }
  const inOwnerSpace = (by: Actor) => ({ ...by, spaceId: owner.spaceId });
  const share = (by: Actor, page: string, spaceAccess?: "view" | "edit") =>
    runAsTenant(inOwnerSpace(by), () =>
      setPageVisibility(
        {
          prisma,
          webOrigin: "https://secondfire.test",
          events: createThreadEvents(prisma),
        } as Parameters<typeof setPageVisibility>[0],
        inOwnerSpace(by),
        { pageId: page, visibility: "people", spaceAccess },
        new AbortController().signal,
      ),
    );
  const invite = (by: Actor, page: string, email: string) =>
    runAsTenant(inOwnerSpace(by), () =>
      grantPage({ prisma, events: createThreadEvents(prisma) }, inOwnerSpace(by), {
        pageId: page,
        email,
      }),
    );

  beforeEach(async () => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    const created = await person();
    owner = created.actor;
    botId = created.botId;
    ({ organizationId } = await system.space.findUniqueOrThrow({
      where: { id: owner.spaceId },
    }));
    ({ id: listId } = await runAsSystem("test fixture", () =>
      createCollection(prisma, owner, {
        name: "Expenses",
        fields: [{ id: "title", name: "What", type: "text", primary: true }],
      }),
    ));
    ({ id: recordId } = await runAsSystem("test fixture", () =>
      saveCollectionRecord(prisma, owner, { collectionId: listId, values: { title: "Lunch" } }),
    ));
    pageId = await savePage(owner);
    await share(owner, pageId, "edit");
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
  const listed = async (viewer: Actor) =>
    (await runAsTenant(viewer, () => listPageReviews(prisma, viewer))).items.map(({ id }) => id);
  const open = (viewer: Actor, version?: number) =>
    runAsTenant(viewer, () => getPageReview(prisma, viewer, { pageId, version }));
  // Reading and following a live source both go through this declaration lookup.
  const source = (viewer: Actor) =>
    runAsTenant(viewer, () => storedPageBinding(prisma)(viewer, { pageId, sourceId: "expenses" }));
  const read = (viewer: Actor) =>
    runAsTenant(viewer, () => service().read(viewer, { pageId, sourceId: "expenses" }));
  const changes = () =>
    [
      { kind: "create", clientNonce: randomUUID(), values: { title: "Taxi" } },
      { kind: "update", recordId, values: { title: "Dinner" } },
      { kind: "delete", recordId },
    ] satisfies PageCollectionChange[];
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

  it("keeps a guest out of a page shared with the whole Space, on every path", async () => {
    const { actor: member } = await teammate();
    const { actor: guest } = await teammate("guest");

    expect(await listed(member)).toContain(pageId);
    expect(await open(member)).toMatchObject({ id: pageId });
    expect(await source(member)).toBeNull();
    expect(await read(member)).toMatchObject({ records: [{ id: recordId }] });
    expect(await firstSignal(member)).toEqual({ type: "tick" });

    // Each path on its own, so a gap in any one of them shows.
    expect.soft(await listed(guest)).not.toContain(pageId);
    await expect.soft(open(guest)).rejects.toThrow();
    await expect.soft(source(guest)).rejects.toThrow();
    await expect.soft(read(guest)).rejects.toThrow();
    for (const change of changes()) await expect.soft(write(guest, change)).rejects.toThrow();
    await expect.soft(firstSignal(guest)).rejects.toThrow();
    expect((await read(owner)).records).toMatchObject([{ values: { title: "Lunch" } }]);
  });

  it("lets a guest invited by name open the page but never its lists", async () => {
    const { actor: guest, email } = await teammate("guest");
    const { source: first } = await system.pageVersion.findUniqueOrThrow({
      where: { pageId_version: { pageId, version: 1 } },
    });
    await system.pageVersion.create({
      data: { pageId, version: 2, title: "Expenses", source: first, code: "", abilities: [] },
    });
    await system.page.update({ where: { id: pageId }, data: { currentVersion: 2 } });
    await invite(owner, pageId, email);

    expect(await listed(guest)).toContain(pageId);
    expect(await open(guest)).toMatchObject({ id: pageId, version: 2 });
    // The invitation starts at the version it was given; the Space's earlier start is not theirs.
    await expect(open(guest, 1)).rejects.toThrow();
    await expect(read(guest)).rejects.toThrow(GUEST_PAGE_LISTS_REFUSAL);
    for (const change of changes())
      await expect(write(guest, change)).rejects.toThrow(GUEST_PAGE_LISTS_REFUSAL);
    await expect(firstSignal(guest)).rejects.toThrow(GUEST_PAGE_LISTS_REFUSAL);
  });

  it("hides an existing pin's list title as soon as the member becomes a guest", async () => {
    vi.stubEnv("SECONDFIRE_DISABLED_WORKSPACE_APPS", "");
    const actor = inOwnerSpace((await teammate()).actor);
    const pins = () =>
      runAsTenant(actor, () => listSidebarPins(prisma, actor, { includeCollections: true }));
    await runAsTenant(actor, () => pinSidebarTarget(prisma, actor, { collectionId: listId }));
    expect(await pins()).toMatchObject([{ collection: { name: "Expenses" } }]);
    await becomeGuest(actor);
    expect(await pins()).toEqual([]);
    // Exercise the service check independently of row-level security.
    expect(
      await runAsSystem("read pins with database visibility", () =>
        listSidebarPins(prisma, actor, { includeCollections: true }),
      ),
    ).toEqual([]);
  });

  it("ends a member's access at once when they become a guest", async () => {
    const { actor: member } = await teammate();
    expect(await open(member)).toMatchObject({ id: pageId });
    await becomeGuest(member);
    expect(await listed(member)).not.toContain(pageId);
    await expect(open(member)).rejects.toThrow();
    await expect(read(member)).rejects.toThrow();
  });

  it("counts a guest as outside the Space when a member shares a page by name", async () => {
    const { actor: author } = await teammate();
    const { email: guestEmail } = await teammate("guest");
    const { email: memberEmail } = await teammate();
    const page = await savePage(author);
    await share(author, page);
    await expect(invite(author, page, guestEmail)).rejects.toThrow(OUTSIDE_SHARING_REFUSAL);
    await expect(invite(author, page, memberEmail)).resolves.toMatchObject({ email: memberEmail });
  });

  it("closes a page's lists to its readers once its owner is a guest", async () => {
    const { actor: member } = await teammate();
    await becomeGuest(owner);
    await expect(read(member)).rejects.toThrow();
  });

  it("leaves pages shared with the Space as they were for guests when the pilot is off", async () => {
    vi.stubEnv("SECONDFIRE_PILOT", "0");
    const { actor: guest } = await teammate("guest");
    expect(await open(guest)).toMatchObject({ id: pageId });
    expect(await read(guest)).toMatchObject({ records: [{ id: recordId }] });
  });
});
