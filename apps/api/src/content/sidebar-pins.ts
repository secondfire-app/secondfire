import type { Actor, SidebarPin, SidebarPinTarget } from "@secondfire/contracts";
import { PageIconColorSchema } from "@secondfire/contracts";
import { ClientError } from "@secondfire/core";
import type { Prisma, PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  orderSidebarPins,
  setSidebarPin,
  sidebarPinOrder,
  signalSidebarChange,
} from "@secondfire/db";
import { collectionsAllowed } from "../routes/secondfire-skill-access.js"; // SECONDFIRE: guests
import { requireSpaceMembership } from "./space-membership.js";

const pinSelect = {
  id: true,
  pageId: true,
  collectionId: true,
  position: true,
  createdAt: true,
  page: {
    select: {
      id: true,
      title: true,
      icon: true,
      iconColor: true,
      botId: true,
      groupId: true,
    },
  },
  collection: {
    select: {
      id: true,
      name: true,
      icon: true,
      iconColor: true,
      kind: true,
      archivedAt: true,
    },
  },
} satisfies Prisma.SidebarPinSelect;

type PinRow = Prisma.SidebarPinGetPayload<{ select: typeof pinSelect }>;

function toSidebarPin(row: PinRow): SidebarPin | null {
  if (row.pageId && row.page) {
    return {
      id: row.id,
      pageId: row.pageId,
      collectionId: null,
      position: row.position,
      createdAt: row.createdAt.toISOString(),
      page: {
        id: row.page.id,
        title: row.page.title,
        icon: row.page.icon,
        iconColor: PageIconColorSchema.safeParse(row.page.iconColor).data ?? null,
        botId: row.page.botId,
        groupId: row.page.groupId,
      },
      collection: null,
    };
  }
  if (row.collectionId && row.collection && !row.collection.archivedAt) {
    return {
      id: row.id,
      pageId: null,
      collectionId: row.collectionId,
      position: row.position,
      createdAt: row.createdAt.toISOString(),
      page: null,
      collection: {
        id: row.collection.id,
        name: row.collection.name,
        icon: row.collection.icon,
        iconColor: PageIconColorSchema.safeParse(row.collection.iconColor).data ?? null,
        kind: row.collection.kind,
      },
    };
  }
  return null;
}

export async function listSidebarPins(
  prisma: PrismaClient,
  actor: Actor,
  options?: { includeCollections?: boolean },
): Promise<SidebarPin[]> {
  await requireSpaceMembership(prisma, actor);
  // SECONDFIRE: guests
  const includeCollections =
    options?.includeCollections && (await collectionsAllowed(prisma, actor));
  const rows = await prisma.sidebarPin.findMany({
    where: {
      spaceId: actor.spaceId,
      userId: actor.userId,
      ...(includeCollections
        ? { OR: [{ pageId: { not: null } }, { collectionId: { not: null } }] }
        : { pageId: { not: null } }),
    },
    select: pinSelect,
    orderBy: sidebarPinOrder,
  });
  return rows.flatMap((row) => {
    const pin = toSidebarPin(row);
    return pin ? [pin] : [];
  });
}

export async function pinSidebarTarget(
  prisma: PrismaClient,
  actor: Actor,
  target: SidebarPinTarget,
  events?: ThreadEvents,
): Promise<SidebarPin> {
  // SECONDFIRE: guests
  if (target.collectionId && !(await collectionsAllowed(prisma, actor)))
    throw new ClientError("NOT_FOUND", "Collection not found");
  const { pin, changed } = await prisma.$transaction(async (tx) => {
    const changed = await setSidebarPin(tx, actor, target, true);
    const row = await tx.sidebarPin.findFirstOrThrow({
      where: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        pageId: target.pageId,
        collectionId: target.collectionId,
      },
      select: pinSelect,
    });
    const pin = toSidebarPin(row);
    if (!pin) throw new ClientError("NOT_FOUND", "Item not found");
    return { pin, changed };
  });
  if (changed) await signalSidebarChange(events, actor, Boolean(target.pageId));
  return pin;
}

export async function unpinSidebarTarget(
  prisma: PrismaClient,
  actor: Actor,
  target: SidebarPinTarget,
  events?: ThreadEvents,
): Promise<{ ok: true }> {
  // SECONDFIRE: guests
  if (target.collectionId && !(await collectionsAllowed(prisma, actor)))
    throw new ClientError("NOT_FOUND", "Collection not found");
  const removed = await prisma.$transaction((tx) => setSidebarPin(tx, actor, target, false));
  if (removed) await signalSidebarChange(events, actor, Boolean(target.pageId));
  return { ok: true };
}

export async function reorderSidebarPins(
  prisma: PrismaClient,
  actor: Actor,
  pinIds: readonly string[],
  events?: ThreadEvents,
): Promise<SidebarPin[]> {
  const visible = await collectionsAllowed(prisma, actor); // SECONDFIRE: guests
  const { rows, changed } = await prisma.$transaction(async (tx) => {
    const changed = await orderSidebarPins(tx, actor, pinIds, visible); // SECONDFIRE: guests
    const rows = await tx.sidebarPin.findMany({
      where: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        ...(visible ? {} : { pageId: { not: null } }),
      }, // SECONDFIRE: guests
      select: pinSelect,
      orderBy: sidebarPinOrder,
    });
    return { rows, changed };
  });
  if (changed) await signalSidebarChange(events, actor, true);
  return rows.flatMap((row) => toSidebarPin(row) ?? []);
}
