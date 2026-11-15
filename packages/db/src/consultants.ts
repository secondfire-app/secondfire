import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Actor } from "@rakazo/contracts";
import { ConsultantCommentText, ConsultantToken, readKoalaAppearance } from "@rakazo/contracts";
import type { Prisma, PrismaClient } from "./client.js";
import { runAsSystem } from "./row-security.js";
import { requireSpaceOwner } from "./space-members.js";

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
  new ConsultantError("FORBIDDEN", "Questo indirizzo ha già un conto Koala completo");
const ok = { ok: true as const };
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
const active = { removedAt: null };
const openInvite = () => ({ usedAt: null, cancelledAt: null, expiresAt: { gt: new Date() } });

/** Only the existence of this exact user's row leaves the system scope. Never cached across requests. */
export function isConsultantAccount(
  prisma: Pick<PrismaClient, "consultantAccount">,
  userId: string,
): Promise<boolean> {
  return runAsSystem("identify this session's consultant account", async () =>
    Boolean(
      await prisma.consultantAccount.findUnique({ where: { userId }, select: { userId: true } }),
    ),
  );
}

const pageSelect = {
  id: true,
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

/** Every mutation and single-document read serializes with revocation for that company. */
export function createConsultantService(prisma: PrismaClient) {
  const system = <T>(reason: string, work: () => Promise<T>) =>
    runAsSystem(`consultant: ${reason}`, work);
  const locked = <T>(
    spaceId: string,
    reason: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ) =>
    system(reason, () =>
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`koala-consultant:${spaceId}`}))`;
        return work(tx);
      }),
    );
  const account = async (tx: Prisma.TransactionClient, userId: string) => {
    const row = await tx.consultantAccount.findUnique({ where: { userId } });
    if (!row) throw new ConsultantError("FORBIDDEN", "Accesso riservato al consulente");
    return row;
  };
  const companyPerson = async (tx: Prisma.TransactionClient, actor: Actor) => {
    if (await tx.consultantAccount.findUnique({ where: { userId: actor.userId } }))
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
        assignment: active,
        page: { spaceId },
      },
      include: shareInclude,
    });
    if (!row) throw missing();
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
  const summary = async (tx: Prisma.TransactionClient, share: Share, userId: string) => {
    const read = await tx.consultantRead.findUnique({
      where: { shareId_userId: { shareId: share.id, userId } },
    });
    const newComments = await tx.consultantComment.count({
      where: {
        shareId: share.id,
        authorUserId: { not: userId },
        ...(read ? { createdAt: { gt: read.readAt } } : {}),
      },
    });
    const last = await tx.consultantComment.findFirst({
      where: { shareId: share.id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    const page = share.page;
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
        Math.max(page.updatedAt.getTime(), last?.createdAt.getTime() ?? 0),
      ).toISOString(),
      newComments,
      changed: Boolean(read && page.currentVersion > read.version),
    };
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
    await tx.consultantComment.create({
      data: { shareId: share.id, authorUserId: userId, text: parsed.data },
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
    const where = { shareId_userId: { shareId: share.id, userId } };
    const previous = await tx.consultantRead.findUnique({ where });
    await tx.consultantRead.upsert({
      where,
      create: { shareId: share.id, userId, readAt, version: input.version },
      update: {
        readAt: previous && previous.readAt > readAt ? previous.readAt : readAt,
        version: Math.max(previous?.version ?? 0, input.version),
      },
    });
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
  const join = async (tx: Prisma.TransactionClient, token: string, userId: string) => {
    const invite = await inviteForToken(tx, token);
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
        consultant: { include: { user: { select: { name: true } } } },
        shares: { where: active, select: { pageId: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((row) => ({
      consultantId: row.consultantId,
      name: row.consultant.user.name,
      firm: row.consultant.firm,
      profession: row.consultant.profession,
      documents: row.shares.length,
      shared: row.shares.some((share) => share.pageId === pageId),
    }));
  };
  const ownDocuments = async (tx: Prisma.TransactionClient, actor: Actor) => {
    await companyPerson(tx, actor);
    const rows = await tx.consultantShare.findMany({
      where: {
        spaceId: actor.spaceId,
        ...active,
        assignment: active,
        page: { userId: actor.userId, spaceId: actor.spaceId },
      },
      include: shareInclude,
    });
    return sortDocuments(
      await Promise.all(
        rows.map(async (share) => ({
          ...(await summary(tx, share, actor.userId)),
          consultantId: share.consultantId,
          consultantName: share.assignment.consultant.user.name,
        })),
      ),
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
      locked(spaceId, "read this consultant's shared list", async (tx) => {
        await account(tx, userId);
        if (
          !(await tx.consultantAssignment.findFirst({
            where: { spaceId, consultantId: userId, ...active },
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
        return sortDocuments(await Promise.all(rows.map((row) => summary(tx, row, userId))));
      }),
    document: (userId: string, spaceId: string, pageId: string) =>
      locked(spaceId, "read the current compiled version of this shared page", async (tx) => {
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
      locked(spaceId, "read this consultant's conversation", async (tx) =>
        comments(tx, await shared(tx, userId, spaceId, pageId), userId),
      ),
    comment: (userId: string, spaceId: string, pageId: string, text: string) =>
      locked(spaceId, "write a human consultant comment", async (tx) =>
        comment(tx, await shared(tx, userId, spaceId, pageId), userId, text),
      ),
    removeComment: (userId: string, spaceId: string, pageId: string, commentId: string) =>
      locked(spaceId, "remove this consultant's own comment", async (tx) =>
        removeComment(tx, await shared(tx, userId, spaceId, pageId), userId, commentId),
      ),
    markRead: (
      userId: string,
      input: { spaceId: string; pageId: string; through: string; version: number },
    ) =>
      locked(input.spaceId, "record this consultant's read", async (tx) =>
        markRead(tx, await shared(tx, userId, input.spaceId, input.pageId), userId, input),
      ),
    listConsultants: (actor: Actor) =>
      locked(actor.spaceId, "owner lists consultants", async (tx) => {
        await owner(tx, actor);
        return personRows(tx, actor.spaceId);
      }),
    forPage: (actor: Actor, pageId: string) =>
      locked(actor.spaceId, "page creator chooses recipients", async (tx) => {
        await ownPage(tx, actor, pageId);
        const people = await personRows(tx, actor.spaceId, pageId);
        const shares = await tx.consultantShare.findMany({
          where: { pageId, spaceId: actor.spaceId, ...active, assignment: active },
          select: {
            id: true,
            consultantId: true,
            reads: { where: { userId: actor.userId }, select: { readAt: true } },
          },
        });
        const unread = new Set<string>();
        for (const share of shares) {
          const read = share.reads[0];
          const question = await tx.consultantComment.findFirst({
            where: {
              shareId: share.id,
              authorUserId: share.consultantId,
              ...(read ? { createdAt: { gt: read.readAt } } : {}),
            },
            select: { id: true },
          });
          if (question) unread.add(share.consultantId);
        }
        return people.map((person) => ({ ...person, unread: unread.has(person.consultantId) }));
      }),
    setShare: (actor: Actor, input: { pageId: string; consultantId: string; shared: boolean }) =>
      locked(actor.spaceId, "page creator changes a share", async (tx) => {
        await ownPage(tx, actor, input.pageId);
        if (
          !(await tx.consultantAssignment.findFirst({
            where: { spaceId: actor.spaceId, consultantId: input.consultantId, ...active },
          }))
        )
          throw missing();
        const where = {
          pageId_consultantId: { pageId: input.pageId, consultantId: input.consultantId },
        };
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
      }),
    ownDocuments: (actor: Actor) =>
      locked(actor.spaceId, "list only pages this person shared", (tx) => ownDocuments(tx, actor)),
    summary: (actor: Actor) =>
      locked(actor.spaceId, "count consultants and this person's unread questions", async (tx) => ({
        consultants: await tx.consultantAssignment.count({
          where: { spaceId: actor.spaceId, ...active },
        }),
        unread: (await ownDocuments(tx, actor)).some((row) => row.newComments > 0),
      })),
    ownerComments: (actor: Actor, input: { pageId: string; consultantId: string }) =>
      locked(actor.spaceId, "page creator reads one conversation", async (tx) =>
        comments(tx, await conversation(tx, actor, input.pageId, input.consultantId), actor.userId),
      ),
    ownerComment: (actor: Actor, input: { pageId: string; consultantId: string; text: string }) =>
      locked(actor.spaceId, "page creator writes one human comment", async (tx) =>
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
      locked(actor.spaceId, "page creator removes own comment", async (tx) =>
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
      locked(actor.spaceId, "record page creator's read", async (tx) =>
        markRead(
          tx,
          await conversation(tx, actor, input.pageId, input.consultantId),
          actor.userId,
          input,
        ),
      ),
    invite: (actor: Actor, webOrigin: string) =>
      locked(actor.spaceId, "owner creates a single-use consultant invite", async (tx) => {
        await owner(tx, actor);
        if (
          (await tx.consultantInvite.count({
            where: { spaceId: actor.spaceId, ...openInvite() },
          })) >= 20
        )
          throw new ConsultantError("CONFLICT", "Hai già 20 inviti aperti");
        if (
          (await tx.consultantAssignment.count({ where: { spaceId: actor.spaceId, ...active } })) >=
          20
        )
          throw new ConsultantError("CONFLICT", "Hai già 20 consulenti in questa azienda");
        const token = randomBytes(32).toString("base64url");
        const expiresAt = new Date(Date.now() + 7 * 86400000);
        await tx.consultantInvite.create({
          data: {
            spaceId: actor.spaceId,
            createdByUserId: actor.userId,
            tokenHash: tokenHash(token),
            expiresAt,
          },
        });
        return {
          token,
          url: new URL(`/consultant/invite/${token}`, webOrigin).href,
          expiresAt: expiresAt.toISOString(),
        };
      }),
    cancelInvites: (actor: Actor) =>
      locked(actor.spaceId, "owner cancels consultant invites", async (tx) => {
        await owner(tx, actor);
        await tx.consultantInvite.updateMany({
          where: { spaceId: actor.spaceId, ...openInvite() },
          data: { cancelledAt: new Date() },
        });
        return ok;
      }),
    remove: (actor: Actor, consultantId: string) =>
      locked(actor.spaceId, "owner revokes consultant assignment and all shares", async (tx) => {
        await owner(tx, actor);
        const removedAt = new Date();
        await tx.consultantAssignment.updateMany({
          where: { spaceId: actor.spaceId, consultantId, ...active },
          data: { removedAt },
        });
        await tx.consultantShare.updateMany({
          where: { spaceId: actor.spaceId, consultantId, ...active },
          data: { removedAt },
        });
        return ok;
      }),
    previewInvite: (token: string) =>
      system("preview only the company named by this invite hash", async () => ({
        name: (await inviteForToken(prisma, token)).space.name,
      })),
    acceptInvite: (userId: string, token: string) =>
      system("resolve this invitation for an existing consultant", async () => {
        if (!(await isConsultantAccount(prisma, userId))) throw completeAccount();
        const invite = await inviteForToken(prisma, token);
        return locked(invite.spaceId, "consume this consultant invitation", (tx) =>
          join(tx, token, userId),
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
            await inviteForToken(tx, input.token);
            const email = input.email.trim().toLowerCase();
            if (await tx.user.findUnique({ where: { email }, select: { id: true } }))
              throw completeAccount();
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
            return join(tx, input.token, userId);
          },
        );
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
