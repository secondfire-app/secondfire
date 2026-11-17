import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "./client.js";
import { koalaTicketCommentWhere, koalaTicketWhere } from "./koala-access-tickets.js";
import { KOALA_USE_EDIT_CONSENT_REQUIRED, koalaUseEditApproved } from "./koala-use-edits.js";
import { koalaUseMetadata } from "./koala-use-metadata.js";
import type { KoalaUseContext } from "./koala-use-origin.js";
import { koalaUseOrigin } from "./koala-use-origin.js";
import { koalaUseRecordWhere } from "./koala-use-records.js";

type Database = PrismaClient | Prisma.TransactionClient;
export type KoalaUsePromotionKind = "scratchpad" | "ticket" | "comment";
export type KoalaUsePromotion = {
  kind: KoalaUsePromotionKind;
  id: string;
  version: string;
  alreadyCommon: boolean;
  lines: string[];
  agents: string[];
  parentId?: string;
};

async function origin(db: Database, context: KoalaUseContext, kind: string, id: string) {
  const [row] = await koalaUseMetadata(
    db,
    () => db.$queryRaw<Array<{ chatScoped: boolean; name: string | null }>>`
    SELECT o."chatScoped",b.name FROM koala_use_origins o LEFT JOIN bots b ON b.id=o."botId"
    WHERE o.kind=${kind} AND o."itemId"=${id} AND o."spaceId"=${context.spaceId}`,
  );
  return row;
}

/** A preview contains only the item and, when needed, its private parent; never sibling comments. */
export async function koalaUseReadPromotion(
  db: Database,
  context: KoalaUseContext,
  kind: KoalaUsePromotionKind,
  id: string,
): Promise<KoalaUsePromotion | null> {
  let row: unknown;
  let parent: unknown;
  let parentId: string | undefined;
  let lines: string[];
  let parentOrigin: Awaited<ReturnType<typeof origin>>;
  if (kind === "scratchpad") {
    const item = await db.scratchpadItem.findFirst({
      where: {
        id,
        spaceId: context.spaceId,
        botId: context.botId,
        AND: [await koalaUseRecordWhere(db as PrismaClient, kind, context)],
      },
    });
    if (!item) return null;
    row = item;
    lines = [item.title, item.notes, `Status: ${item.status}`];
  } else if (kind === "ticket") {
    const item = await db.ticket.findFirst({
      where: { id, spaceId: context.spaceId, ...(await koalaTicketWhere(db, context)) },
    });
    if (!item) return null;
    row = item;
    lines = [
      item.title,
      item.description ?? "",
      `Status: ${item.status}`,
      `Priority: ${item.priority}`,
    ];
  } else {
    const item = await db.ticketComment.findFirst({
      where: { id, spaceId: context.spaceId, AND: [await koalaTicketCommentWhere(db, context)] },
      include: { ticket: true },
    });
    if (!item) return null;
    row = { ...item, ticket: undefined };
    parentOrigin = await origin(db, context, "ticket", item.ticketId);
    if (parentOrigin?.chatScoped) {
      parent = item.ticket;
      parentId = item.ticketId;
    }
    lines = [
      ...(parentId
        ? [
            item.ticket.title,
            item.ticket.description ?? "",
            `Status: ${item.ticket.status}`,
            `Priority: ${item.ticket.priority}`,
          ]
        : []),
      item.body,
    ];
  }
  const source = await origin(db, context, kind, id);
  const version = createHash("sha256")
    .update(JSON.stringify({ row, parent, source, parentOrigin }))
    .digest("hex");
  return {
    kind,
    id,
    version,
    alreadyCommon: !source?.chatScoped && !parentId,
    lines,
    agents: [
      ...new Set(
        [source?.name, parentOrigin?.name].filter((name): name is string => Boolean(name)),
      ),
    ],
    ...(parentId ? { parentId } : {}),
  };
}

/** Promote the exact preview atomically; a comment can never outlive a still-private parent. */
export async function koalaUsePromote(
  db: PrismaClient,
  context: KoalaUseContext,
  preview: KoalaUsePromotion,
) {
  return db.$transaction(async (tx) => {
    const current = await koalaUseOrigin(tx, context, true);
    if (!current?.personal) throw new Error("Resource not found");
    const before = await koalaUseReadPromotion(tx, context, preview.kind, preview.id);
    if (!before) throw new Error("Resource not found");
    if (before.parentId)
      await tx.$queryRaw`SELECT id FROM tickets WHERE id=${before.parentId} FOR UPDATE`;
    if (preview.kind === "scratchpad")
      await tx.$queryRaw`SELECT id FROM scratchpad_items WHERE id=${preview.id} FOR UPDATE`;
    else if (preview.kind === "ticket")
      await tx.$queryRaw`SELECT id FROM tickets WHERE id=${preview.id} FOR UPDATE`;
    else await tx.$queryRaw`SELECT id FROM ticket_comments WHERE id=${preview.id} FOR UPDATE`;
    const live = await koalaUseReadPromotion(tx, context, preview.kind, preview.id);
    if (!live) throw new Error("Resource not found");
    if (live.version !== preview.version)
      throw new Error("The item changed after the preview. Ask again; nothing changed.");
    if (
      current.chatScoped &&
      !live.alreadyCommon &&
      !koalaUseEditApproved(current.sourceRunId, preview.kind, preview.id, preview.version)
    )
      throw new Error(KOALA_USE_EDIT_CONSENT_REQUIRED);
    if (!live.alreadyCommon) {
      await koalaUseMetadata(
        tx,
        () => tx.$queryRaw`UPDATE koala_use_origins SET "chatScoped"=false
        WHERE kind=${preview.kind} AND "itemId"=${preview.id} AND "spaceId"=${context.spaceId}`,
      );
      if (live.parentId)
        await koalaUseMetadata(
          tx,
          () => tx.$queryRaw`UPDATE koala_use_origins SET "chatScoped"=false
        WHERE kind='ticket' AND "itemId"=${live.parentId} AND "spaceId"=${context.spaceId}`,
        );
    }
    return { ok: true, kind: live.kind, id: live.id, common: true };
  });
}
