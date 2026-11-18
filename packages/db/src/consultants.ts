import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Actor } from "@rakazo/contracts";
import {
  ConsultantCommentText,
  ConsultantEmail,
  ConsultantToken,
  readKoalaAppearance,
} from "@rakazo/contracts";
import { isOwnerRole } from "./billing/billing.js";
import type { Prisma, PrismaClient } from "./database/client.js";
import { consultantRequestAccount } from "./consultant-request.js";
import { koalaAccessForBot } from "./koala-access.js";
import { koalaConsultantAttribution, koalaVisiblePageShares } from "./koala-access-consultants.js";
import { runAsSystem } from "./database/row-security.js";
import { recordSecurityEvent } from "./account/security-events.js";
import { requireSpaceOwner } from "./spaces/space-members.js";

export class ConsultantError extends Error {
  constructor(
    public readonly code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST" | "CONFLICT",
    message: string,
  ) {
    super(message);
  }
}
const missing = () => new ConsultantError("NOT_FOUND", "Documento o invito non disponibile");
const completeAccount = () =>
  new ConsultantError("FORBIDDEN", "Questo indirizzo ha già un account Koala completo");
const ok = { ok: true as const };
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
const active = { removedAt: null };
const openInvite = () => ({ usedAt: null, cancelledAt: null, expiresAt: { gt: new Date() } });

/** Only the existence of this exact user's row leaves the system scope. Never cached across requests. */
export function isConsultantAccount(
  prisma: Pick<PrismaClient, "consultantAccount">,
  userId: string,
): Promise<boolean> {
  return consultantRequestAccount(userId, () =>
    runAsSystem("identify this session's consultant account", async () =>
      Boolean(
        await prisma.consultantAccount.findUnique({ where: { userId }, select: { userId: true } }),
      ),
    ),
  );
}

const pageSelect = {
  id: true,
  botId: true,
  title: true,
  spaceId: true,
  userId: true,
  currentVersion: true,
  updatedAt: true,
  user: { select: { name: true } },
  bot: { select: { name: true, color: true, koalaAppearance: true } },
} satisfies Prisma.PageSelect;
const shareInclude = {
  page: { select: pageSelect },
  sharedBy: { select: { name: true } },
  assignment: {
    include: {
      consultant: { include: { user: { select: { name: true } } } },
      space: { select: { name: true } },
    },
  },
} satisfies Prisma.ConsultantShareInclude;
type Share = Prisma.ConsultantShareGetPayload<{ include: typeof shareInclude }>;

/** Mutations serialize with revocation after identity checks; reads never take the exclusive lock. */
export function createConsultantService(prisma: PrismaClient) {
  const system = <T>(reason: string, work: () => Promise<T>) =>
    runAsSystem(`consultant: ${reason}`, work);
  const locked = <T>(
    spaceId: string,
    reason: string,
    identify: (db: Prisma.TransactionClient) => Promise<unknown>,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ) =>
    system(reason, async () => {
      await identify(prisma);
      return prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`koala-consultant:${spaceId}`}))`;
        return work(tx);
      });
    });
  const read = <T>(reason: string, work: (db: Prisma.TransactionClient) => Promise<T>) =>
    system(reason, () => work(prisma));
  const account = async (tx: Prisma.TransactionClient, userId: string) => {
    const exists = await isConsultantAccount(tx, userId);
    if (!exists) throw new ConsultantError("FORBIDDEN", "Accesso riservato al consulente");
  };
  const companyPerson = async (tx: Prisma.TransactionClient, actor: Actor) => {
    if (await isConsultantAccount(tx, actor.userId))
      throw new ConsultantError("FORBIDDEN", "Non permesso");
    if (
      !(await tx.spaceMember.findUnique({
        where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
        select: { id: true },
      }))
    )
      throw new ConsultantError("FORBIDDEN", "Non permesso");
  };
  const ownPage = async (tx: Prisma.TransactionClient, actor: Actor, pageId: string) => {
    await companyPerson(tx, actor);
    const page = await tx.page.findFirst({
      where: { id: pageId, spaceId: actor.spaceId, userId: actor.userId },
      select: pageSelect,
    });
    if (!page) throw missing();
    if (page.botId && (await koalaAccessForBot(tx, actor, page.botId)).level === "hidden")
      throw missing();
    return page;
  };
  const owner = async (tx: Prisma.TransactionClient, actor: Actor) => {
    await companyPerson(tx, actor);
    await requireSpaceOwner(tx, actor);
  };
  const shared = async (
    tx: Prisma.TransactionClient,
    userId: string,
    spaceId: string,
    pageId: string,
  ) => {
    await account(tx, userId);
    const row = await tx.consultantShare.findFirst({
      where: {
        pageId,
        spaceId,
        consultantId: userId,
        ...active,
        assignment: { ...active, space: { deletingAt: null } },
        page: { spaceId },
      },
      include: shareInclude,
    });
    if (
      !row ||
      !(await tx.spaceMember.findUnique({
        where: { spaceId_userId: { spaceId, userId: row.page.userId } },
        select: { id: true },
      }))
    )
      throw missing();
    return row;
  };
  const conversation = async (
    tx: Prisma.TransactionClient,
    actor: Actor,
    pageId: string,
    consultantId: string,
  ) => {
    await ownPage(tx, actor, pageId);
    const row = await tx.consultantShare.findFirst({
      where: { pageId, spaceId: actor.spaceId, consultantId, ...active, assignment: active },
      include: shareInclude,
    });
    if (!row) throw missing();
    return row;
  };
  const commentStats = async (
    tx: Prisma.TransactionClient,
    shares: { id: string }[],
    userId: string,
  ) => {
    const ids = shares.map((share) => share.id);
    if (!ids.length)
      return {
        reads: new Map<string, { readAt: Date; version: number }>(),
        counts: new Map<string, number>(),
        last: new Map<string, Date | null>(),
      };
    const reads = new Map(
      (await tx.consultantRead.findMany({ where: { shareId: { in: ids }, userId } })).map((row) => [
        row.shareId,
        row,
      ]),
    );
    const counts = await tx.consultantComment.groupBy({
      by: ["shareId"],
      _count: { _all: true },
      where: {
        authorUserId: { not: userId },
        OR: ids.map((shareId) => ({
          shareId,
          ...(reads.has(shareId) ? { createdAt: { gt: reads.get(shareId)!.readAt } } : {}),
        })),
      },
    });
    const last = await tx.consultantComment.groupBy({
      by: ["shareId"],
      _max: { createdAt: true },
      where: { shareId: { in: ids } },
    });
    return {
      reads,
      counts: new Map(counts.map((row) => [row.shareId, row._count._all])),
      last: new Map(last.map((row) => [row.shareId, row._max.createdAt])),
    };
  };
  const summaries = async (tx: Prisma.TransactionClient, shares: Share[], userId: string) => {
    shares = koalaConsultantAttribution(shares, await isConsultantAccount(tx, userId));
    const stats = await commentStats(tx, shares, userId);
    return shares.map((share) => {
      const page = share.page,
        read = stats.reads.get(share.id);
      return {
        pageId: page.id,
        title: page.title,
        author: {
          name: page.bot?.name ?? page.user.name,
          color: page.bot?.color ?? null,
          koalaAppearance: readKoalaAppearance(page.bot?.koalaAppearance) ?? null,
        },
        sharedBy: share.sharedBy.name,
        updatedAt: page.updatedAt.toISOString(),
        occurredAt: new Date(
          Math.max(page.updatedAt.getTime(), stats.last.get(share.id)?.getTime() ?? 0),
        ).toISOString(),
        newComments: stats.counts.get(share.id) ?? 0,
        changed: Boolean(read && page.currentVersion > read.version),
      };
    });
  };
  const comments = async (tx: Prisma.TransactionClient, share: Share, userId: string) => {
    const through = new Date();
    const read = await tx.consultantRead.findUnique({
      where: { shareId_userId: { shareId: share.id, userId } },
    });
    const rows = await tx.consultantComment.findMany({
      where: { shareId: share.id, createdAt: { lte: through } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        text: true,
        createdAt: true,
        authorUserId: true,
        author: { select: { name: true } },
      },
    });
    return {
      through: through.toISOString(),
      version: share.page.currentVersion,
      comments: rows.map((row) => ({
        id: row.id,
        name: row.author.name,
        affiliation:
          row.authorUserId === share.consultantId
            ? share.assignment.consultant.firm
            : share.assignment.space.name,
        text: row.text,
        createdAt: row.createdAt.toISOString(),
        mine: row.authorUserId === userId,
        unread: row.authorUserId !== userId && (!read || row.createdAt > read.readAt),
      })),
    };
  };
  const comment = async (
    tx: Prisma.TransactionClient,
    share: Share,
    userId: string,
    text: string,
  ) => {
    const parsed = ConsultantCommentText.safeParse(text);
    if (!parsed.success)
      throw new ConsultantError("BAD_REQUEST", "Il commento deve contenere da 1 a 4.000 caratteri");
    // There is deliberately no events, jobs or agent dependency in this service.
    const createdAt = new Date();
    await tx.consultantComment.create({
      data: { shareId: share.id, authorUserId: userId, text: parsed.data, createdAt },
    });
    await markRead(tx, share, userId, {
      through: createdAt.toISOString(),
      version: share.page.currentVersion,
    });
    return ok;
  };
  const removeComment = async (
    tx: Prisma.TransactionClient,
    share: Share,
    userId: string,
    commentId: string,
  ) => {
    const result = await tx.consultantComment.deleteMany({
      where: { id: commentId, shareId: share.id, authorUserId: userId },
    });
    if (!result.count) throw missing();
    return ok;
  };
  const markRead = async (
    tx: Prisma.TransactionClient,
    share: Share,
    userId: string,
    input: { through: string; version: number },
  ) => {
    const readAt = new Date(Math.min(Date.now(), new Date(input.through).getTime()));
    if (!Number.isFinite(readAt.getTime()) || input.version > share.page.currentVersion)
      throw new ConsultantError("BAD_REQUEST", "Lettura non valida");
    await tx.$executeRaw`
      INSERT INTO koala_consultant_reads ("shareId", "userId", "readAt", version)
      VALUES (${share.id}, ${userId}, ${readAt}, ${input.version})
      ON CONFLICT ("shareId", "userId") DO UPDATE SET
        "readAt" = GREATEST(koala_consultant_reads."readAt", EXCLUDED."readAt"),
        version = GREATEST(koala_consultant_reads.version, EXCLUDED.version)`;
    return ok;
  };
  const inviteForToken = async (tx: Prisma.TransactionClient, token: string) => {
    if (!ConsultantToken.safeParse(token).success) throw missing();
    const invite = await tx.consultantInvite.findFirst({
      where: { tokenHash: tokenHash(token), ...openInvite(), space: { deletingAt: null } },
      include: { space: { select: { name: true } } },
    });
    if (!invite) throw missing();
    return invite;
  };
  const inviteEmail = (expected: string, actual: string) => {
    if (!expected || expected.toLowerCase() !== actual.trim().toLowerCase())
      throw new ConsultantError(
        "FORBIDDEN",
        "Questo invito è riservato a un altro indirizzo email",
      );
  };
  const join = async (tx: Prisma.TransactionClient, token: string, userId: string) => {
    const invite = await inviteForToken(tx, token);
    const user = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true },
    });
    inviteEmail(invite.email, user.email);
    const previous = await tx.consultantAssignment.findUnique({
      where: { spaceId_consultantId: { spaceId: invite.spaceId, consultantId: userId } },
    });
    if (
      (!previous || previous.removedAt) &&
      (await tx.consultantAssignment.count({ where: { spaceId: invite.spaceId, ...active } })) >= 20
    )
      throw new ConsultantError("CONFLICT", "Hai già 20 consulenti in questa azienda");
    await tx.consultantAssignment.upsert({
      where: { spaceId_consultantId: { spaceId: invite.spaceId, consultantId: userId } },
      create: {
        spaceId: invite.spaceId,
        consultantId: userId,
        invitedByUserId: invite.createdByUserId,
      },
      update: { removedAt: null, invitedByUserId: invite.createdByUserId, createdAt: new Date() },
    });
    await tx.consultantInvite.update({ where: { id: invite.id }, data: { usedAt: new Date() } });
    return ok;
  };
  const personRows = async (tx: Prisma.TransactionClient, spaceId: string, pageId?: string) => {
    const rows = await tx.consultantAssignment.findMany({
      where: { spaceId, ...active },
      include: {
        consultant: { include: { user: { select: { name: true, email: true } } } },
        shares: {
          where: { ...active, page: { spaceId } },
          select: { pageId: true, page: { select: { userId: true } } },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    const creatorIds = [
      ...new Set(rows.flatMap((row) => row.shares.map((share) => share.page.userId))),
    ];
    const members = new Set(
      (
        await tx.spaceMember.findMany({
          where: { spaceId, userId: { in: creatorIds } },
          select: { userId: true },
        })
      ).map((member) => member.userId),
    );
    return rows.map((row) => {
      const shares = row.shares.filter((share) => members.has(share.page.userId));
      return {
        consultantId: row.consultantId,
        name: row.consultant.user.name,
        email: row.consultant.user.email,
        firm: row.consultant.firm,
        profession: row.consultant.profession,
        documents: shares.length,
        shared: shares.some((share) => share.pageId === pageId),
      };
    });
  };
  const ownDocuments = async (tx: Prisma.TransactionClient, actor: Actor) => {
    await companyPerson(tx, actor);
    let rows = await tx.consultantShare.findMany({
      where: {
        spaceId: actor.spaceId,
        ...active,
        assignment: active,
        page: { userId: actor.userId, spaceId: actor.spaceId },
      },
      include: shareInclude,
    });
    rows = await koalaVisiblePageShares(tx, actor.userId, rows);
    const documents = await summaries(tx, rows, actor.userId);
    return sortDocuments(
      rows.map((share, index) => ({
        ...documents[index]!,
        consultantId: share.consultantId,
        consultantName: share.assignment.consultant.user.name,
      })),
    );
  };
  return {
    profile: (userId: string) =>
      system("read only this consultant's profile", async () => {
        const row = await prisma.consultantAccount.findUnique({
          where: { userId },
          include: { user: { select: { name: true, email: true } } },
        });
        if (!row) throw missing();
        return { ...row.user, firm: row.firm, profession: row.profession };
      }),
    companies: (userId: string) =>
      system("list only this consultant's active companies", async () => {
        await account(prisma, userId);
        return (
          await prisma.consultantAssignment.findMany({
            where: { consultantId: userId, ...active, space: { deletingAt: null } },
            select: { spaceId: true, space: { select: { name: true } } },
            orderBy: { createdAt: "asc" },
          })
        ).map((a) => ({ spaceId: a.spaceId, name: a.space.name }));
      }),
    documents: (userId: string, spaceId: string) =>
      read("read this consultant's shared list", async (tx) => {
        await account(tx, userId);
        if (
          !(await tx.consultantAssignment.findFirst({
            where: { spaceId, consultantId: userId, ...active, space: { deletingAt: null } },
          }))
        )
          throw missing();
        const rows = await tx.consultantShare.findMany({
          where: {
            spaceId,
            consultantId: userId,
            ...active,
            assignment: active,
            page: { spaceId },
          },
          include: shareInclude,
        });
        const members = await tx.spaceMember.findMany({
          where: { spaceId, userId: { in: rows.map((row) => row.page.userId) } },
          select: { userId: true },
        });
        const creators = new Set(members.map((member) => member.userId));
        return sortDocuments(
          await summaries(
            tx,
            rows.filter((row) => creators.has(row.page.userId)),
            userId,
          ),
        );
      }),
    document: (userId: string, spaceId: string, pageId: string) =>
      read("read the current compiled version of this shared page", async (tx) => {
        const share = await shared(tx, userId, spaceId, pageId);
        const version = await tx.pageVersion.findUnique({
          where: { pageId_version: { pageId, version: share.page.currentVersion } },
          select: { code: true, version: true },
        });
        if (!version) throw missing();
        return {
          title: share.page.title,
          ...version,
          updatedAt: share.page.updatedAt.toISOString(),
        };
      }),
    comments: (userId: string, spaceId: string, pageId: string) =>
      read("read this consultant's conversation", async (tx) =>
        comments(tx, await shared(tx, userId, spaceId, pageId), userId),
      ),
    comment: (userId: string, spaceId: string, pageId: string, text: string) =>
      locked(
        spaceId,
        "write a human consultant comment",
        (tx) => account(tx, userId),
        async (tx) => comment(tx, await shared(tx, userId, spaceId, pageId), userId, text),
      ),
    removeComment: (userId: string, spaceId: string, pageId: string, commentId: string) =>
      locked(
        spaceId,
        "remove this consultant's own comment",
        (tx) => account(tx, userId),
        async (tx) =>
          removeComment(tx, await shared(tx, userId, spaceId, pageId), userId, commentId),
      ),
    markRead: (
      userId: string,
      input: { spaceId: string; pageId: string; through: string; version: number },
    ) =>
      read("record this consultant's read", async (tx) =>
        markRead(tx, await shared(tx, userId, input.spaceId, input.pageId), userId, input),
      ),
    listConsultants: (actor: Actor) =>
      read("owner lists consultants", async (tx) => {
        await owner(tx, actor);
        return personRows(tx, actor.spaceId);
      }),
    forPage: (actor: Actor, pageId: string) =>
      read("page creator chooses recipients", async (tx) => {
        await ownPage(tx, actor, pageId);
        const people = await personRows(tx, actor.spaceId, pageId);
        const shares = await tx.consultantShare.findMany({
          where: { pageId, spaceId: actor.spaceId, ...active, assignment: active },
          select: { id: true, consultantId: true },
        });
        const stats = await commentStats(tx, shares, actor.userId);
        const unread = new Set(
          shares
            .filter((share) => (stats.counts.get(share.id) ?? 0) > 0)
            .map((share) => share.consultantId),
        );
        const membership = await tx.spaceMember.findUniqueOrThrow({
          where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
          select: { role: true },
        });
        return people.map(({ email, ...person }) => ({
          ...person,
          ...(isOwnerRole(membership.role) ? { email } : {}),
          unread: unread.has(person.consultantId),
        }));
      }),
    setShare: (actor: Actor, input: { pageId: string; consultantId: string; shared: boolean }) =>
      locked(
        actor.spaceId,
        "page creator changes a share",
        (tx) => companyPerson(tx, actor),
        async (tx) => {
          if (input.shared) await ownPage(tx, actor, input.pageId);
          else {
            await companyPerson(tx, actor);
            const page = await tx.page.findFirst({
              where: { id: input.pageId, spaceId: actor.spaceId },
              select: { userId: true },
            });
            if (!page) throw missing();
            if (page.userId !== actor.userId) await requireSpaceOwner(tx, actor);
          }
          if (
            !(await tx.consultantAssignment.findFirst({
              where: { spaceId: actor.spaceId, consultantId: input.consultantId, ...active },
            }))
          )
            throw missing();
          const where = {
            pageId_consultantId: { pageId: input.pageId, consultantId: input.consultantId },
          };
          // Revocation preserves the conversation; resharing restores the same comments and reads.
          if (input.shared)
            await tx.consultantShare.upsert({
              where,
              create: {
                pageId: input.pageId,
                consultantId: input.consultantId,
                spaceId: actor.spaceId,
                sharedByUserId: actor.userId,
              },
              update: { removedAt: null, sharedByUserId: actor.userId },
            });
          else
            await tx.consultantShare.updateMany({
              where: { ...where.pageId_consultantId, spaceId: actor.spaceId },
              data: { removedAt: new Date() },
            });
          return ok;
        },
      ),
    ownDocuments: (actor: Actor) =>
      read("list only pages this person shared", (tx) => ownDocuments(tx, actor)),
    summary: (actor: Actor) =>
      read("count consultants and this person's unread questions", async (tx) => {
        await companyPerson(tx, actor);
        const member = await tx.spaceMember.findUnique({
          where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
          select: { role: true },
        });
        return {
          consultants: await tx.consultantAssignment.count({
            where: { spaceId: actor.spaceId, ...active },
          }),
          unread: (await ownDocuments(tx, actor)).some((row) => row.newComments > 0),
          canInvite: Boolean(member && isOwnerRole(member.role)),
        };
      }),
    ownerComments: (actor: Actor, input: { pageId: string; consultantId: string }) =>
      read("page creator reads one conversation", async (tx) =>
        comments(tx, await conversation(tx, actor, input.pageId, input.consultantId), actor.userId),
      ),
    ownerComment: (actor: Actor, input: { pageId: string; consultantId: string; text: string }) =>
      locked(
        actor.spaceId,
        "page creator writes one human comment",
        (tx) => companyPerson(tx, actor),
        async (tx) =>
          comment(
            tx,
            await conversation(tx, actor, input.pageId, input.consultantId),
            actor.userId,
            input.text,
          ),
      ),
    ownerRemoveComment: (
      actor: Actor,
      input: { pageId: string; consultantId: string; commentId: string },
    ) =>
      locked(
        actor.spaceId,
        "page creator removes own comment",
        (tx) => companyPerson(tx, actor),
        async (tx) =>
          removeComment(
            tx,
            await conversation(tx, actor, input.pageId, input.consultantId),
            actor.userId,
            input.commentId,
          ),
      ),
    ownerMarkRead: (
      actor: Actor,
      input: { pageId: string; consultantId: string; through: string; version: number },
    ) =>
      read("record page creator's read", async (tx) =>
        markRead(
          tx,
          await conversation(tx, actor, input.pageId, input.consultantId),
          actor.userId,
          input,
        ),
      ),
    invite: (actor: Actor, webOrigin: string, address: string) =>
      locked(
        actor.spaceId,
        "owner creates a single-use consultant invite",
        (tx) => owner(tx, actor),
        async (tx) => {
          await owner(tx, actor);
          if (
            (await tx.consultantInvite.count({
              where: { spaceId: actor.spaceId, ...openInvite() },
            })) >= 20
          )
            throw new ConsultantError("CONFLICT", "Hai già 20 inviti aperti");
          if (
            (await tx.consultantAssignment.count({
              where: { spaceId: actor.spaceId, ...active },
            })) >= 20
          )
            throw new ConsultantError("CONFLICT", "Hai già 20 consulenti in questa azienda");
          const email = ConsultantEmail.safeParse(address);
          if (!email.success)
            throw new ConsultantError("BAD_REQUEST", "Indica un indirizzo email valido");
          const token = randomBytes(32).toString("base64url");
          const expiresAt = new Date(Date.now() + 7 * 86400000);
          await tx.consultantInvite.create({
            data: {
              spaceId: actor.spaceId,
              createdByUserId: actor.userId,
              tokenHash: tokenHash(token),
              email: email.data,
              expiresAt,
            },
          });
          return {
            token,
            url: new URL(`/consultant/invite/${token}`, webOrigin).href,
            expiresAt: expiresAt.toISOString(),
          };
        },
      ),
    cancelInvites: (actor: Actor) =>
      locked(
        actor.spaceId,
        "owner cancels consultant invites",
        (tx) => owner(tx, actor),
        async (tx) => {
          await owner(tx, actor);
          await tx.consultantInvite.updateMany({
            where: { spaceId: actor.spaceId, ...openInvite() },
            data: { cancelledAt: new Date() },
          });
          return ok;
        },
      ),
    remove: (actor: Actor, consultantId: string) =>
      locked(
        actor.spaceId,
        "owner revokes consultant assignment and all shares",
        (tx) => owner(tx, actor),
        async (tx) => {
          await owner(tx, actor);
          const removedAt = new Date();
          const person = await tx.user.findUnique({
            where: { id: consultantId },
            select: { email: true },
          });
          if (person)
            await tx.consultantInvite.updateMany({
              where: {
                spaceId: actor.spaceId,
                email: { equals: person.email, mode: "insensitive" },
                ...openInvite(),
              },
              data: { cancelledAt: removedAt },
            });
          await tx.consultantAssignment.updateMany({
            where: { spaceId: actor.spaceId, consultantId, ...active },
            data: { removedAt },
          });
          await tx.consultantShare.updateMany({
            where: { spaceId: actor.spaceId, consultantId, ...active },
            data: { removedAt },
          });
          return ok;
        },
      ).then(async (result) => {
        await recordSecurityEvent({
          type: "consultant.assignment.removed",
          userId: actor.userId,
          spaceId: actor.spaceId,
          metadata: { consultantId },
        });
        return result;
      }),
    previewInvite: (token: string) =>
      system("preview only the company named by this invite hash", async () => ({
        name: (await inviteForToken(prisma, token)).space.name,
      })),
    acceptInvite: (userId: string, token: string) =>
      system("resolve this invitation for an existing consultant", async () => {
        if (!(await isConsultantAccount(prisma, userId))) throw completeAccount();
        const invite = await inviteForToken(prisma, token);
        return locked(
          invite.spaceId,
          "consume this consultant invitation",
          (tx) => account(tx, userId),
          (tx) => join(tx, token, userId),
        );
      }),
    register: (input: {
      token: string;
      email: string;
      name: string;
      passwordHash: string;
      firm: string;
      profession: string;
    }) =>
      system("resolve an invitation before creating a consultant-only identity", async () => {
        const invite = await inviteForToken(prisma, input.token);
        return locked(
          invite.spaceId,
          "atomically create an exclusive consultant and consume its invitation",
          async (tx) => {
            const found = await inviteForToken(tx, input.token);
            inviteEmail(found.email, input.email);
          },
          async (tx) => {
            inviteEmail((await inviteForToken(tx, input.token)).email, input.email);
            const email = input.email.trim().toLowerCase();
            const existing = await tx.user.findFirst({
              where: { email: { equals: email, mode: "insensitive" } },
              select: { consultantAccount: { select: { userId: true } } },
            });
            if (existing?.consultantAccount)
              throw new ConsultantError(
                "CONFLICT",
                "Hai già un account consulente: entra e accetta l'invito",
              );
            if (existing) throw completeAccount();
            const userId = randomUUID();
            await tx.user.create({ data: { id: userId, email, name: input.name, locale: "it" } });
            await tx.account.create({
              data: {
                id: randomUUID(),
                userId,
                accountId: userId,
                providerId: "credential",
                password: input.passwordHash,
              },
            });
            await tx.consultantAccount.create({
              data: { userId, firm: input.firm, profession: input.profession },
            });
            await join(tx, input.token, userId);
            return userId;
          },
        ).then(async (userId) => {
          await recordSecurityEvent({
            type: "auth.sign_up",
            userId,
            spaceId: invite.spaceId,
            metadata: { kind: "consultant" },
          });
          return ok;
        });
      }),
  };
}
function sortDocuments<T extends { newComments: number; changed: boolean; occurredAt: string }>(
  rows: T[],
): T[] {
  return rows.sort(
    (a, b) =>
      Number(Boolean(b.newComments || b.changed)) - Number(Boolean(a.newComments || a.changed)) ||
      b.occurredAt.localeCompare(a.occurredAt),
  );
}
